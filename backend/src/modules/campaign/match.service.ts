import { Injectable, NotFoundException } from '@nestjs/common';
import {
  DiscrepancyStatus,
  LedgerSide,
  LedgerStatus,
  MatchMode,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MatchingRules } from './rules/default-rules';
import {
  EntryLite,
  MatchOutcome,
  runMatching,
} from './matching/campaign-matcher';
import { suggestPairs } from './matching/similarity.util';
import { toCsv, toExcel } from './export.util';

export interface RunScope {
  category?: string;
  from?: string;
  to?: string;
}

@Injectable()
export class MatchService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Suggestions d'appariement par similarité (références + montants) sur les
   * entrées non appariées. RG-10 : propositions scorées et expliquées,
   * l'humain confirme via matchManual.
   */
  async suggestions(campaignId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { rules: true },
    });
    const rules = campaign?.rules as unknown as MatchingRules | undefined;
    // Aide désactivée → aucune proposition (les suggestions ne servent que de
    // complément au rapprochement automatique : résidu d'écarts / non-appariés).
    if (rules && (rules.assist ?? rules.aiAssist) === false) return [];
    const { left, right } = await this.unmatched(campaignId);
    const toLite = (e: { id: string; externalRef: string; amount: bigint }) => ({
      id: e.id,
      ref: e.externalRef,
      amount: Number(e.amount),
    });
    const pairs = suggestPairs(left.map(toLite), right.map(toLite));
    // Enrichit avec les libellés pour l'affichage.
    const byId = new Map(
      [...left, ...right].map((e) => [e.id, e]),
    );
    return pairs.map((p) => ({
      ...p,
      left: byId.get(p.left_id),
      right: byId.get(p.right_id),
    }));
  }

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

    // Périmètre d'appariement du run (catégorie/période). Le mode agit comme
    // un FILTRE EXCLUSIF : seules les lignes du périmètre sont candidates.
    const scopeFilter: Prisma.LedgerEntryWhereInput = { campaignId };
    if (scope.category) scopeFilter.category = scope.category;
    if (scope.from || scope.to) {
      scopeFilter.valueDate = {};
      if (scope.from) scopeFilter.valueDate.gte = new Date(scope.from);
      if (scope.to) scopeFilter.valueDate.lte = new Date(scope.to);
    }

    // Relancer = recalcul complet : on réinitialise TOUTE la campagne
    // (MATCHED/DISCREPANCY/UNMATCHED → LOADED) et on purge tous les
    // résultats/écarts, quel que soit le mode. Le run n'apparie ensuite que
    // les lignes du périmètre choisi ; les autres restent « à traiter ».
    // Seuls les écarts encore OUVERTS sont purgés : un écart pris en charge,
    // proposé à l'ajustement, validé, écarté ou escaladé porte une décision
    // humaine et doit survivre au recalcul — sinon le travail de l'analyste
    // et la validation du superviseur disparaîtraient au prochain run.
    await this.prisma.$transaction([
      this.prisma.matchResult.deleteMany({ where: { campaignId } }),
      this.prisma.campaignDiscrepancy.deleteMany({
        where: { campaignId, status: DiscrepancyStatus.OPEN },
      }),
      this.prisma.ledgerEntry.updateMany({
        where: { campaignId, status: { not: LedgerStatus.STAGED } },
        data: { status: LedgerStatus.LOADED },
      }),
    ]);

    const where: Prisma.LedgerEntryWhereInput = {
      ...scopeFilter,
      status: { in: [LedgerStatus.LOADED, LedgerStatus.UNMATCHED] },
    };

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

    const outcome: MatchOutcome = runMatching(left, right, rules);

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
        // Ne pas redoubler un écart conservé : si la même paire porte déjà
        // une décision humaine, le recalcul ne doit pas en créer une copie
        // à l'état OPEN à côté.
        const preserved = await tx.campaignDiscrepancy.findMany({
          where: { campaignId },
          select: { leftEntryId: true, rightEntryId: true },
        });
        const preservedKeys = new Set(
          preserved.map((d) => `${d.leftEntryId ?? ''}:${d.rightEntryId ?? ''}`),
        );
        const fresh = outcome.discrepancies.filter(
          (d) => !preservedKeys.has(`${d.leftEntryId ?? ''}:${d.rightEntryId ?? ''}`),
        );
        await tx.campaignDiscrepancy.createMany({
          data: fresh.map((d) => ({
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

  /**
   * Écarts enrichis des détails des lignes concernées (côté gauche/droite) :
   * référence, montant, date, catégorie, contrepartie. Paginé (page
   * 1-indexée) — un `take: 500` fixe chargeait toute la page d'un coup avec
   * la jointure sur les entrées gauche/droite, lent dès que la campagne
   * accumule des écarts. Les exports CSV/Excel (`discrepancyTable`) restent
   * séparés et non paginés : un export doit couvrir tous les écarts.
   */
  async listDiscrepancies(campaignId: string, page = 1, pageSize = 30) {
    const where = { campaignId };
    const take = Math.min(Math.max(pageSize, 1), 200);
    const skip = (Math.max(page, 1) - 1) * take;

    const [discrepancies, total] = await Promise.all([
      this.prisma.campaignDiscrepancy.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.campaignDiscrepancy.count({ where }),
    ]);

    return {
      items: await this.enrichDiscrepancies(discrepancies),
      total,
      page: Math.max(page, 1),
      pageSize: take,
    };
  }

  /** Tous les écarts enrichis, sans pagination — réservé aux exports CSV/Excel. */
  private async allDiscrepanciesEnriched(campaignId: string) {
    const discrepancies = await this.prisma.campaignDiscrepancy.findMany({
      where: { campaignId },
      orderBy: { createdAt: 'desc' },
    });
    return this.enrichDiscrepancies(discrepancies);
  }

  /** Charge en une fois les entrées gauche/droite référencées par des écarts. */
  private async enrichDiscrepancies<
    T extends { leftEntryId: string | null; rightEntryId: string | null },
  >(discrepancies: T[]) {
    const ids = discrepancies
      .flatMap((d) => [d.leftEntryId, d.rightEntryId])
      .filter((x): x is string => Boolean(x));
    const entries = ids.length
      ? await this.prisma.ledgerEntry.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            externalRef: true,
            amount: true,
            valueDate: true,
            category: true,
            counterparty: true,
          },
        })
      : [];
    const byId = new Map(entries.map((e) => [e.id, e]));

    return discrepancies.map((d) => ({
      ...d,
      left: d.leftEntryId ? (byId.get(d.leftEntryId) ?? null) : null,
      right: d.rightEntryId ? (byId.get(d.rightEntryId) ?? null) : null,
    }));
  }

  /** Export CSV des écarts d'une campagne, avec détails et explication. */
  /** Données tabulaires des écarts (en-têtes + lignes), base des exports. */
  private async discrepancyTable(
    campaignId: string,
  ): Promise<{ header: string[]; rows: (string | number)[][] }> {
    // Un export doit couvrir tous les écarts, pas une seule page : le
    // plafond de pageSize (200) de listDiscrepancies() ne convient pas ici,
    // on requête donc directement sans pagination.
    const data = await this.allDiscrepanciesEnriched(campaignId);
    const header = [
      'TYPE',
      'STATUT',
      'REF_GAUCHE',
      'MONTANT_GAUCHE',
      'DATE_GAUCHE',
      'REF_DROITE',
      'MONTANT_DROITE',
      'DATE_DROITE',
      'ECART_MONTANT',
      'CATEGORIE',
      'CONTREPARTIE',
      'EXPLICATION',
    ];
    const rows = data.map((d) => {
      const l = d.left;
      const r = d.right;
      return [
        d.type,
        d.status,
        l?.externalRef ?? '',
        l ? Number(l.amount) : '',
        l ? l.valueDate.toISOString() : '',
        r?.externalRef ?? '',
        r ? Number(r.amount) : '',
        r ? r.valueDate.toISOString() : '',
        d.amountGap !== null && d.amountGap !== undefined
          ? Number(d.amountGap)
          : '',
        l?.category ?? r?.category ?? '',
        l?.counterparty ?? r?.counterparty ?? '',
        d.comment ?? '',
      ];
    });
    return { header, rows };
  }

  async exportDiscrepancies(campaignId: string): Promise<string> {
    const { header, rows } = await this.discrepancyTable(campaignId);
    return toCsv(header, rows);
  }

  async exportDiscrepanciesExcel(campaignId: string): Promise<Buffer> {
    const { header, rows } = await this.discrepancyTable(campaignId);
    return toExcel('Écarts', header, rows);
  }

  // ─────────────── Mode un à un (appariement manuel) ───────────────

  /** Entrées non encore appariées, par côté (pour l'appariement manuel). */
  async unmatched(campaignId: string) {
    const where = {
      campaignId,
      status: { in: [LedgerStatus.LOADED, LedgerStatus.UNMATCHED, LedgerStatus.DISCREPANCY] },
    };
    const [left, right] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where: { ...where, side: LedgerSide.LEFT },
        select: { id: true, externalRef: true, matchingKey: true, amount: true, valueDate: true, counterparty: true, status: true },
        take: 200,
      }),
      this.prisma.ledgerEntry.findMany({
        where: { ...where, side: LedgerSide.RIGHT },
        select: { id: true, externalRef: true, matchingKey: true, amount: true, valueDate: true, counterparty: true, status: true },
        take: 200,
      }),
    ]);
    return { left, right };
  }

  /** Apparie manuellement deux entrées (RG-10 : décision humaine). */
  async matchManual(campaignId: string, leftId: string, rightId: string, userId?: string) {
    const [l, r] = await Promise.all([
      this.prisma.ledgerEntry.findFirst({ where: { id: leftId, campaignId, side: LedgerSide.LEFT } }),
      this.prisma.ledgerEntry.findFirst({ where: { id: rightId, campaignId, side: LedgerSide.RIGHT } }),
    ]);
    if (!l || !r) throw new NotFoundException('Entrées introuvables.');

    const run = await this.prisma.matchRun.create({
      data: {
        campaignId,
        mode: MatchMode.MANUAL,
        rulesSnapshot: {} as Prisma.InputJsonValue,
        matchedCount: 1,
        discrepancyCount: 0,
        autoMatchRate: 0,
        triggeredBy: userId ?? null,
        finishedAt: new Date(),
      },
    });
    await this.prisma.$transaction([
      this.prisma.matchResult.create({
        data: { campaignId, runId: run.id, leftEntryId: leftId, rightEntryId: rightId, method: 'MANUAL', score: 1 },
      }),
      this.prisma.ledgerEntry.updateMany({
        where: { id: { in: [leftId, rightId] } },
        data: { status: LedgerStatus.MATCHED },
      }),
      // Si ces entrées portaient un écart, on le clôt.
      this.prisma.campaignDiscrepancy.deleteMany({
        where: { campaignId, OR: [{ leftEntryId: leftId }, { rightEntryId: rightId }] },
      }),
    ]);
    return { matched: true };
  }

  /** Appariements manuels de la campagne, du plus récent au plus ancien, avec leur auteur. */
  async manualMatches(campaignId: string) {
    const results = await this.prisma.matchResult.findMany({
      where: { campaignId, method: 'MANUAL' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        createdAt: true,
        run: { select: { triggeredBy: true } },
        leftEntry: { select: { externalRef: true, amount: true, valueDate: true } },
        rightEntry: { select: { externalRef: true, amount: true, valueDate: true } },
      },
    });

    const userIds = [...new Set(results.map((r) => r.run?.triggeredBy).filter((id): id is string => !!id))];
    const users = userIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })
      : [];
    const names = new Map(users.map((u) => [u.id, u.fullName]));

    return results.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      matchedBy: r.run?.triggeredBy ? names.get(r.run.triggeredBy) ?? null : null,
      left: r.leftEntry,
      right: r.rightEntry,
    }));
  }

  /** Défait un appariement manuel (remet en UNMATCHED). */
  async unmatch(campaignId: string, leftId: string, rightId: string) {
    await this.prisma.$transaction([
      this.prisma.matchResult.deleteMany({
        where: { campaignId, leftEntryId: leftId, rightEntryId: rightId },
      }),
      this.prisma.ledgerEntry.updateMany({
        where: { id: { in: [leftId, rightId] } },
        data: { status: LedgerStatus.UNMATCHED },
      }),
    ]);
    return { unmatched: true };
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
