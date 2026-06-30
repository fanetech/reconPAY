import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CampaignType,
  LedgerSide,
  LedgerStatus,
  MatchMode,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AiClientService } from '../../ai/ai-client.service';
import { MatchingRules } from './rules/default-rules';
import {
  EntryLite,
  MatchOutcome,
  runExternalValidation,
  runMatching,
} from './matching/campaign-matcher';
import { toCsv, toExcel } from './export.util';

export interface RunScope {
  category?: string;
  from?: string;
  to?: string;
}

@Injectable()
export class MatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiClientService,
  ) {}

  /**
   * Suggestions d'appariement par l'IA (matching flou) sur les entrées non
   * appariées. RG-10 : propositions scorées, l'humain confirme via matchManual.
   */
  async aiSuggestions(campaignId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { rules: true },
    });
    const rules = campaign?.rules as unknown as MatchingRules | undefined;
    // Aide IA désactivée → aucune proposition (les suggestions ne servent que
    // de complément à la stratégie active : résidu d'écarts / paires à confirmer).
    if (rules && rules.aiAssist === false) return [];
    const { left, right } = await this.unmatched(campaignId);
    const toLite = (e: { id: string; externalRef: string; amount: bigint }) => ({
      id: e.id,
      ref: e.externalRef,
      amount: Number(e.amount),
    });
    const pairs = await this.ai.fuzzyMatch(
      left.map(toLite),
      right.map(toLite),
    );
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

    // Périmètre du run (catégorie/période). Le scope cadre aussi le reset.
    const scopeFilter: Prisma.LedgerEntryWhereInput = { campaignId };
    if (scope.category) scopeFilter.category = scope.category;
    if (scope.from || scope.to) {
      scopeFilter.valueDate = {};
      if (scope.from) scopeFilter.valueDate.gte = new Date(scope.from);
      if (scope.to) scopeFilter.valueDate.lte = new Date(scope.to);
    }

    // Relancer = recalcul propre : on réinitialise les lignes déjà traitées du
    // périmètre (MATCHED/DISCREPANCY → LOADED) et on purge leurs résultats/écarts.
    const scopedIds = (
      await this.prisma.ledgerEntry.findMany({
        where: { ...scopeFilter, status: { not: LedgerStatus.STAGED } },
        select: { id: true },
      })
    ).map((e) => e.id);
    if (scopedIds.length > 0) {
      await this.prisma.$transaction([
        this.prisma.matchResult.deleteMany({
          where: {
            campaignId,
            OR: [
              { leftEntryId: { in: scopedIds } },
              { rightEntryId: { in: scopedIds } },
            ],
          },
        }),
        this.prisma.campaignDiscrepancy.deleteMany({
          where: {
            campaignId,
            OR: [
              { leftEntryId: { in: scopedIds } },
              { rightEntryId: { in: scopedIds } },
            ],
          },
        }),
        this.prisma.ledgerEntry.updateMany({
          where: { id: { in: scopedIds } },
          data: { status: LedgerStatus.LOADED },
        }),
      ]);
    }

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

    // Le type de campagne choisit le moteur. VALIDATION_EXPORT n'a pas de RIGHT
    // (validation directe, cf. validateExport()).
    // Stratégie MANUAL → pas de rapprochement déterministe : les lignes restent
    // LOADED et sont appariées à la main (avec aide IA si activée).
    const normalizationOn = rules.strategy !== 'MANUAL';
    const outcome: MatchOutcome = !normalizationOn
      ? { matches: [], discrepancies: [], matchedLeftIds: [], matchedRightIds: [] }
      : campaign.type === CampaignType.EXTERNAL_VALIDATION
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

  /**
   * Écarts enrichis des détails des lignes concernées (côté gauche/droite) :
   * référence, montant, date, catégorie, contrepartie.
   */
  async listDiscrepancies(campaignId: string) {
    const discrepancies = await this.prisma.campaignDiscrepancy.findMany({
      where: { campaignId },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    // Charge en une fois toutes les entrées référencées par les écarts.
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
    const data = await this.listDiscrepancies(campaignId);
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

  /** Données tabulaires de la liste validée (entrées MATCHED). */
  private async validatedTable(
    campaignId: string,
  ): Promise<{ header: string[]; rows: (string | number)[][] }> {
    const entries = await this.prisma.ledgerEntry.findMany({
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
    const header = ['REFERENCE', 'AMOUNT', 'CURRENCY', 'VALUE_DATE', 'COUNTERPARTY', 'CATEGORY'];
    const rows = entries.map((r) => [
      r.externalRef,
      Number(r.amount),
      r.currency,
      r.valueDate.toISOString(),
      r.counterparty ?? '',
      r.category ?? '',
    ]);
    return { header, rows };
  }

  /** Exporte la liste validée en CSV. */
  async exportValidated(campaignId: string): Promise<string> {
    const { header, rows } = await this.validatedTable(campaignId);
    return toCsv(header, rows);
  }

  /** Exporte la liste validée en Excel. */
  async exportValidatedExcel(campaignId: string): Promise<Buffer> {
    const { header, rows } = await this.validatedTable(campaignId);
    return toExcel('Liste validée', header, rows);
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
