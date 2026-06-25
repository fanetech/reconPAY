import { Injectable, NotFoundException } from '@nestjs/common';
import {
  LedgerSide,
  LedgerStatus,
  MatchMode,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MatchingRules } from './rules/default-rules';
import { EntryLite, runMatching } from './matching/campaign-matcher';

export interface RunScope {
  category?: string;
  from?: string;
  to?: string;
}

@Injectable()
export class MatchService {
  constructor(private readonly prisma: PrismaService) {}

  /** Lance un rapprochement (global ou batch) sur les entrées LOADED. */
  async run(
    campaignId: string,
    mode: MatchMode,
    scope: RunScope,
    userId?: string,
  ) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
    });
    if (!campaign) throw new NotFoundException('Campagne introuvable.');
    const rules = campaign.rules as unknown as MatchingRules;

    const where: Prisma.LedgerEntryWhereInput = {
      campaignId,
      status: { in: [LedgerStatus.LOADED, LedgerStatus.UNMATCHED] },
    };
    if (scope.category) where.category = scope.category;
    if (scope.from || scope.to) {
      where.valueDate = {};
      if (scope.from) where.valueDate.gte = new Date(scope.from);
      if (scope.to) where.valueDate.lte = new Date(scope.to);
    }

    const entries = await this.prisma.ledgerEntry.findMany({
      where,
      select: {
        id: true,
        side: true,
        externalRef: true,
        matchingKey: true,
        amount: true,
        valueDate: true,
        category: true,
      },
    });
    const left = entries.filter((e) => e.side === LedgerSide.LEFT) as EntryLite[];
    const right = entries.filter((e) => e.side === LedgerSide.RIGHT) as EntryLite[];

    const outcome = runMatching(left, right, rules);

    const run = await this.prisma.matchRun.create({
      data: {
        campaignId,
        mode,
        scope: scope as Prisma.InputJsonValue,
        rulesSnapshot: rules as unknown as Prisma.InputJsonValue,
        matchedCount: outcome.matches.length,
        discrepancyCount: outcome.discrepancies.length,
        autoMatchRate:
          left.length > 0 ? outcome.matchedLeftIds.length / left.length : 0,
        triggeredBy: userId ?? null,
        finishedAt: new Date(),
      },
    });

    await this.prisma.$transaction(async (tx) => {
      if (outcome.matches.length > 0) {
        await tx.matchResult.createMany({
          data: outcome.matches.map((m) => ({
            campaignId,
            runId: run.id,
            leftEntryId: m.leftId,
            rightEntryId: m.rightId,
            method: m.method,
            score: m.score,
          })),
        });
      }
      const matchedIds = [
        ...outcome.matchedLeftIds,
        ...outcome.matchedRightIds,
      ];
      if (matchedIds.length > 0) {
        await tx.ledgerEntry.updateMany({
          where: { id: { in: matchedIds } },
          data: { status: LedgerStatus.MATCHED },
        });
      }
      if (outcome.discrepancies.length > 0) {
        await tx.campaignDiscrepancy.createMany({
          data: outcome.discrepancies.map((d) => ({
            campaignId,
            leftEntryId: d.leftEntryId,
            rightEntryId: d.rightEntryId,
            type: d.type,
            suggestedType: d.type,
            amountGap: d.amountGap,
            comment: d.comment,
          })),
        });
        const discIds = outcome.discrepancies
          .flatMap((d) => [d.leftEntryId, d.rightEntryId])
          .filter((x): x is string => Boolean(x));
        if (discIds.length > 0) {
          await tx.ledgerEntry.updateMany({
            where: { id: { in: discIds } },
            data: { status: LedgerStatus.DISCREPANCY },
          });
        }
      }
    });

    await this.prisma.campaign.update({
      where: { id: campaignId },
      data: { status: 'REVIEW', stats: { lastRunId: run.id } as Prisma.InputJsonValue },
    });

    return this.prisma.matchRun.findUnique({ where: { id: run.id } });
  }

  async listRuns(campaignId: string) {
    return this.prisma.matchRun.findMany({
      where: { campaignId },
      orderBy: { startedAt: 'desc' },
      take: 20,
    });
  }

  /** Catégories distinctes présentes dans le registre (pour le mode batch). */
  async categories(campaignId: string) {
    const rows = await this.prisma.ledgerEntry.findMany({
      where: { campaignId, category: { not: null } },
      distinct: ['category'],
      select: { category: true },
    });
    return rows.map((r) => r.category).filter(Boolean);
  }

  async listDiscrepancies(campaignId: string) {
    return this.prisma.campaignDiscrepancy.findMany({
      where: { campaignId },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  async stats(campaignId: string) {
    const [matched, discrepancy, unmatched, loaded] = await Promise.all([
      this.prisma.ledgerEntry.count({ where: { campaignId, status: LedgerStatus.MATCHED } }),
      this.prisma.ledgerEntry.count({ where: { campaignId, status: LedgerStatus.DISCREPANCY } }),
      this.prisma.ledgerEntry.count({ where: { campaignId, status: LedgerStatus.UNMATCHED } }),
      this.prisma.ledgerEntry.count({ where: { campaignId, status: LedgerStatus.LOADED } }),
    ]);
    const openDiscrepancies = await this.prisma.campaignDiscrepancy.count({
      where: { campaignId },
    });
    return { matched, discrepancy, unmatched, loaded, openDiscrepancies };
  }
}
