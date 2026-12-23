import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { IndicatorHistoryService } from './indicator-history.service';

/**
 * Moteur d'indicateurs de pilotage (KPI) par campagne : calcul à intervalle
 * régulier + à la demande, mis en cache dans Redis pour un affichage temps
 * quasi-réel (ENF-03). Système déterministe : chaque valeur est une agrégation
 * SQL directe du registre, sans modèle statistique.
 */

export interface CategoryIndicator {
  category: string;
  count: number; // total gauche+droite (rétro-compat)
  countLeft: number; // nb de transactions (côté gauche)
  countRight: number; // nb de paiements/règlements (côté droit)
  countGap: number; // nb de lignes en écart (DISCREPANCY)
  amount: string; // BigInt sérialisé (total gauche+droite, rétro-compat)
  amountLeft: string; // total des transactions (côté gauche)
  amountRight: string; // total des paiements/règlements (côté droit)
  amountGap: string; // montant des lignes en écart (DISCREPANCY)
  failureRate: number; // part de lignes en écart [0..1]
}

/** Libellé du groupe de lignes sans moyen de paiement renseigné (à exclure des alertes). */
export const NO_PAYMENT_METHOD_LABEL = 'Sans moyen de paiement';

/** Même structure que CategoryIndicator, ventilée par moyen de paiement (Orange, Moov...) plutôt que par canal. */
export interface PaymentMethodIndicator {
  paymentMethod: string;
  count: number;
  countLeft: number;
  countRight: number;
  countGap: number;
  amount: string;
  amountLeft: string;
  amountRight: string;
  amountGap: string;
  failureRate: number;
}

export interface CampaignIndicators {
  campaignId: string;
  generatedAt: string;
  autoMatchRate: number; // rapprochées / (rapprochées + écarts) [0..1]
  counts: {
    matched: number;
    discrepancy: number;
    unmatched: number;
    loaded: number;
  };
  amounts: {
    left: string; // total des transactions (côté gauche)
    right: string; // total des paiements/règlements (côté droit)
    gap: string; // montant des lignes en écart (DISCREPANCY)
  };
  volumeByCategory: CategoryIndicator[];
  volumeByPaymentMethod: PaymentMethodIndicator[];
  avgLatencyDays: number | null; // délai moyen gauche↔droite des paires rapprochées
  openDiscrepancies: number;
  avgResolutionHours: number | null; // délai moyen de traitement des écarts clos
}

const CACHE_TTL = 60; // secondes (rafraîchissement ≤ 1 min)

@Injectable()
export class IndicatorsService {
  private readonly logger = new Logger(IndicatorsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly history: IndicatorHistoryService,
  ) {}

  private cacheKey(campaignId: string): string {
    return `indicators:${campaignId}`;
  }

  /** Indicateurs d'une campagne (cache Redis, TTL 60 s). */
  async get(campaignId: string): Promise<CampaignIndicators> {
    const cached = await this.redis.getJson<CampaignIndicators>(
      this.cacheKey(campaignId),
    );
    if (cached) return cached;
    return this.refresh(campaignId);
  }

  /** Recalcule et met en cache les indicateurs d'une campagne. */
  async refresh(campaignId: string): Promise<CampaignIndicators> {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true },
    });
    if (!campaign) throw new NotFoundException('Campagne introuvable.');

    const data = await this.compute(campaignId);
    await this.redis.setJson(this.cacheKey(campaignId), data, CACHE_TTL);
    return data;
  }

  /** Recalcul planifié pour toutes les campagnes ayant des données. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async scheduledRefresh(): Promise<void> {
    try {
      const campaigns = await this.prisma.campaign.findMany({
        where: { entries: { some: { status: { not: 'STAGED' } } } },
        select: { id: true },
      });
      // L'historisation est portée par le cron seul : `refresh()` est aussi
      // appelé à chaque évaluation d'alerte et à chaque affichage hors cache,
      // y déposer un relevé fausserait la série (cadence irrégulière).
      for (const c of campaigns) {
        const data = await this.refresh(c.id);
        try {
          await this.history.record(data);
        } catch (e) {
          this.logger.warn(
            `Historisation échouée pour ${c.id}: ${e instanceof Error ? e.message : e}`,
          );
        }
      }
      this.logger.log(`Indicateurs recalculés pour ${campaigns.length} campagne(s).`);
    } catch (e) {
      this.logger.error(
        `Échec du recalcul planifié: ${e instanceof Error ? e.message : e}`,
      );
    }
  }

  private async compute(campaignId: string): Promise<CampaignIndicators> {
    const [matched, discrepancy, unmatched, loaded, openDiscrepancies] =
      await Promise.all([
        this.prisma.ledgerEntry.count({ where: { campaignId, status: 'MATCHED' } }),
        this.prisma.ledgerEntry.count({ where: { campaignId, status: 'DISCREPANCY' } }),
        this.prisma.ledgerEntry.count({ where: { campaignId, status: 'UNMATCHED' } }),
        this.prisma.ledgerEntry.count({ where: { campaignId, status: 'LOADED' } }),
        this.prisma.campaignDiscrepancy.count({
          where: { campaignId, status: { in: ['OPEN', 'IN_PROGRESS', 'ESCALATED'] } },
        }),
      ]);

    // Volumes + montants par côté + taux d'échec par catégorie (canal).
    // Périmètre : uniquement les lignes TRAITÉES par le rapprochement
    // (MATCHED/DISCREPANCY/UNMATCHED). Les lignes LOADED (« à traiter »,
    // ex. canaux non couverts par le dernier run en mode exclusif) sont
    // exclues pour rester cohérent avec le run — elles restent visibles via
    // le compteur « À traiter ».
    const categoryRows = await this.prisma.$queryRaw<
      Array<{
        category: string;
        count: bigint;
        count_left: bigint;
        count_right: bigint;
        amount: bigint;
        amount_left: bigint;
        amount_right: bigint;
        amount_gap: bigint;
        failed: bigint;
      }>
    >(Prisma.sql`
      SELECT COALESCE("category", 'Sans catégorie') AS category,
             COUNT(*)::bigint AS count,
             COUNT(*) FILTER (WHERE "side" = 'LEFT')::bigint AS count_left,
             COUNT(*) FILTER (WHERE "side" = 'RIGHT')::bigint AS count_right,
             COALESCE(SUM("amount"), 0)::bigint AS amount,
             COALESCE(SUM("amount") FILTER (WHERE "side" = 'LEFT'), 0)::bigint AS amount_left,
             COALESCE(SUM("amount") FILTER (WHERE "side" = 'RIGHT'), 0)::bigint AS amount_right,
             COALESCE(SUM("amount") FILTER (WHERE "status" = 'DISCREPANCY'), 0)::bigint AS amount_gap,
             COUNT(*) FILTER (WHERE "status" = 'DISCREPANCY')::bigint AS failed
      FROM "LedgerEntry"
      WHERE "campaignId" = ${campaignId}
        AND "status" IN ('MATCHED', 'DISCREPANCY', 'UNMATCHED')
      GROUP BY 1
      ORDER BY count DESC
    `);

    // Même ventilation, par moyen de paiement (Orange/Moov...) plutôt que
    // par canal — même périmètre (lignes traitées uniquement).
    const paymentMethodRows = await this.prisma.$queryRaw<
      Array<{
        paymentMethod: string;
        count: bigint;
        count_left: bigint;
        count_right: bigint;
        amount: bigint;
        amount_left: bigint;
        amount_right: bigint;
        amount_gap: bigint;
        failed: bigint;
      }>
    >(Prisma.sql`
      SELECT COALESCE("paymentMethod", ${NO_PAYMENT_METHOD_LABEL}) AS "paymentMethod",
             COUNT(*)::bigint AS count,
             COUNT(*) FILTER (WHERE "side" = 'LEFT')::bigint AS count_left,
             COUNT(*) FILTER (WHERE "side" = 'RIGHT')::bigint AS count_right,
             COALESCE(SUM("amount"), 0)::bigint AS amount,
             COALESCE(SUM("amount") FILTER (WHERE "side" = 'LEFT'), 0)::bigint AS amount_left,
             COALESCE(SUM("amount") FILTER (WHERE "side" = 'RIGHT'), 0)::bigint AS amount_right,
             COALESCE(SUM("amount") FILTER (WHERE "status" = 'DISCREPANCY'), 0)::bigint AS amount_gap,
             COUNT(*) FILTER (WHERE "status" = 'DISCREPANCY')::bigint AS failed
      FROM "LedgerEntry"
      WHERE "campaignId" = ${campaignId}
        AND "status" IN ('MATCHED', 'DISCREPANCY', 'UNMATCHED')
      GROUP BY 1
      ORDER BY count DESC
    `);

    // Totaux globaux par côté + montant des écarts (même périmètre : traité).
    const totalsRows = await this.prisma.$queryRaw<
      Array<{ amount_left: bigint; amount_right: bigint; amount_gap: bigint }>
    >(Prisma.sql`
      SELECT COALESCE(SUM("amount") FILTER (WHERE "side" = 'LEFT'), 0)::bigint AS amount_left,
             COALESCE(SUM("amount") FILTER (WHERE "side" = 'RIGHT'), 0)::bigint AS amount_right,
             COALESCE(SUM("amount") FILTER (WHERE "status" = 'DISCREPANCY'), 0)::bigint AS amount_gap
      FROM "LedgerEntry"
      WHERE "campaignId" = ${campaignId}
        AND "status" IN ('MATCHED', 'DISCREPANCY', 'UNMATCHED')
    `);
    const totals = totalsRows[0] ?? {
      amount_left: 0n,
      amount_right: 0n,
      amount_gap: 0n,
    };

    // Latence moyenne (jours) entre les deux côtés des paires rapprochées.
    const latencyRows = await this.prisma.$queryRaw<
      Array<{ days: number | null }>
    >(Prisma.sql`
      SELECT AVG(ABS(EXTRACT(EPOCH FROM (r."valueDate" - l."valueDate")))) / 86400.0 AS days
      FROM "MatchResult" m
      JOIN "LedgerEntry" l ON l."id" = m."leftEntryId"
      JOIN "LedgerEntry" r ON r."id" = m."rightEntryId"
      WHERE m."campaignId" = ${campaignId}
    `);

    // Délai moyen de traitement (heures) des écarts clos.
    const resolutionRows = await this.prisma.$queryRaw<
      Array<{ hours: number | null }>
    >(Prisma.sql`
      SELECT AVG(EXTRACT(EPOCH FROM ("updatedAt" - "createdAt"))) / 3600.0 AS hours
      FROM "CampaignDiscrepancy"
      WHERE "campaignId" = ${campaignId} AND "status" IN ('RESOLVED', 'DISCARDED')
    `);

    const denom = matched + discrepancy;
    const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

    return {
      campaignId,
      generatedAt: new Date().toISOString(),
      autoMatchRate: denom > 0 ? round(matched / denom) : 0,
      counts: { matched, discrepancy, unmatched, loaded },
      amounts: {
        left: totals.amount_left.toString(),
        right: totals.amount_right.toString(),
        gap: totals.amount_gap.toString(),
      },
      volumeByCategory: categoryRows.map((r) => ({
        category: r.category,
        count: Number(r.count),
        countLeft: Number(r.count_left),
        countRight: Number(r.count_right),
        countGap: Number(r.failed),
        amount: r.amount.toString(),
        amountLeft: r.amount_left.toString(),
        amountRight: r.amount_right.toString(),
        amountGap: r.amount_gap.toString(),
        failureRate:
          Number(r.count) > 0 ? round(Number(r.failed) / Number(r.count)) : 0,
      })),
      volumeByPaymentMethod: paymentMethodRows.map((r) => ({
        paymentMethod: r.paymentMethod,
        count: Number(r.count),
        countLeft: Number(r.count_left),
        countRight: Number(r.count_right),
        countGap: Number(r.failed),
        amount: r.amount.toString(),
        amountLeft: r.amount_left.toString(),
        amountRight: r.amount_right.toString(),
        amountGap: r.amount_gap.toString(),
        failureRate:
          Number(r.count) > 0 ? round(Number(r.failed) / Number(r.count)) : 0,
      })),
      avgLatencyDays:
        latencyRows[0]?.days !== null && latencyRows[0]?.days !== undefined
          ? round(Number(latencyRows[0].days), 2)
          : null,
      openDiscrepancies,
      avgResolutionHours:
        resolutionRows[0]?.hours !== null && resolutionRows[0]?.hours !== undefined
          ? round(Number(resolutionRows[0].hours), 2)
          : null,
    };
  }
}
