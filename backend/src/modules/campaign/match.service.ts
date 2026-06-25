import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CampaignType,
  LedgerSide,
  LedgerStatus,
  MatchMode,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MatchingRules } from './rules/default-rules';
import {
  EntryLite,
  runExternalValidation,
  runMatching,
} from './matching/campaign-matcher';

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
        label: true,
      },
    });
    const left = entries.filter((e) => e.side === LedgerSide.LEFT) as EntryLite[];
    const right = entries.filter((e) => e.side === LedgerSide.RIGHT) as EntryLite[];

    // Le type de campagne choisit le moteur. VALIDATION_EXPORT n'a pas de RIGHT
    // (validation directe, cf. validateExport()).
    const outcome =
      campaign.type === CampaignType.EXTERNAL_VALIDATION
        ? runExternalValidation(left, right, rules)
        : runMatching(left, right, rules);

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

  /**
   * Validation (type VALIDATION_EXPORT) : marque MATCHED les LEFT qui passent
   * les critères de validation, DISCREPANCY ceux qui nécessitent une revue
   * (montant > seuil ou score de risque IA élevé). RG-10 : pas d'action auto
   * irréversible, l'humain exporte ensuite.
   */
  async validate(campaignId: string, userId?: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
    });
    if (!campaign) throw new NotFoundException('Campagne introuvable.');
    const rules = campaign.rules as unknown as MatchingRules;
    const maxAmount = rules.validation?.maxAmount ?? Number.MAX_SAFE_INTEGER;
    const riskThreshold = rules.validation?.riskScoreThreshold ?? 1;

    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        campaignId,
        side: LedgerSide.LEFT,
        status: { in: [LedgerStatus.LOADED, LedgerStatus.UNMATCHED] },
      },
      select: { id: true, amount: true, aiRiskScore: true },
    });

    const validIds: string[] = [];
    const reviewIds: string[] = [];
    for (const e of entries) {
      const risky = (e.aiRiskScore ?? 0) >= riskThreshold;
      const tooBig = Number(e.amount) > maxAmount;
      if (risky || tooBig) reviewIds.push(e.id);
      else validIds.push(e.id);
    }

    await this.prisma.$transaction(async (tx) => {
      if (validIds.length > 0) {
        await tx.ledgerEntry.updateMany({
          where: { id: { in: validIds } },
          data: { status: LedgerStatus.MATCHED },
        });
      }
      if (reviewIds.length > 0) {
        await tx.ledgerEntry.updateMany({
          where: { id: { in: reviewIds } },
          data: { status: LedgerStatus.DISCREPANCY },
        });
        await tx.campaignDiscrepancy.createMany({
          data: reviewIds.map((id) => ({
            campaignId,
            leftEntryId: id,
            type: 'OTHER' as const,
            suggestedType: 'OTHER' as const,
            comment: 'Revue manuelle requise avant export (seuil/risque).',
          })),
        });
      }
    });

    await this.prisma.matchRun.create({
      data: {
        campaignId,
        mode: MatchMode.GLOBAL,
        rulesSnapshot: rules as unknown as Prisma.InputJsonValue,
        matchedCount: validIds.length,
        discrepancyCount: reviewIds.length,
        autoMatchRate:
          entries.length > 0 ? validIds.length / entries.length : 0,
        triggeredBy: userId ?? null,
        finishedAt: new Date(),
      },
    });
    await this.prisma.campaign.update({
      where: { id: campaignId },
      data: { status: 'REVIEW' },
    });

    return { validated: validIds.length, toReview: reviewIds.length };
  }

  /** Exporte la liste validée (entrées MATCHED) en CSV. */
  async exportValidated(campaignId: string): Promise<string> {
    const rows = await this.prisma.ledgerEntry.findMany({
      where: { campaignId, side: LedgerSide.LEFT, status: LedgerStatus.MATCHED },
      orderBy: { valueDate: 'asc' },
      select: {
        externalRef: true,
        amount: true,
        currency: true,
        valueDate: true,
        counterparty: true,
        category: true,
      },
    });
    const header = 'REFERENCE,AMOUNT,CURRENCY,VALUE_DATE,COUNTERPARTY,CATEGORY';
    const lines = rows.map(
      (r) =>
        `${r.externalRef},${r.amount.toString()},${r.currency},${r.valueDate.toISOString()},${r.counterparty ?? ''},${r.category ?? ''}`,
    );
    return [header, ...lines].join('\n');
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
