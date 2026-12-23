import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { NO_PAYMENT_METHOD_LABEL } from '../indicators/indicators.service';

export interface DashboardData {
  generatedAt: string;
  totals: {
    campaigns: number;
    entries: number;
    matched: number;
    discrepancy: number;
    matchRate: number;
  };
  /** Transactions (côté gauche) par moyen de paiement : nombre et montant en FCFA. */
  volumeByPaymentMethod: Array<{ paymentMethod: string; count: number; amount: string }>;
  openDiscrepancies: number;
  discrepancyByType: Array<{ type: string; count: number }>;
  activeAlerts: number;
  alertsBySeverity: Array<{ severity: string; count: number }>;
  campaignsByStatus: Array<{ status: string; count: number }>;
  /** Remboursements confirmés par un superviseur (écarts Doublon / Manquant partenaire). */
  refunds: {
    count: number;
    amount: string;
    byMethod: Array<{ method: string; count: number; amount: string }>;
  };
  /** Versements reçus des partenaires face à ce qu'ils doivent encore verser. */
  settlements: {
    due: string;
    received: string;
    outstanding: string;
    /** Part déjà versée du dû (0 à 1). */
    rate: number;
    /** Versé cumulé et reste à verser à la fin de chaque jour de versement. */
    series: Array<{ date: string; received: string; outstanding: string }>;
  };
}

const CACHE_KEY = 'dashboard:summary:v5';
const SERIES_MAX_POINTS = 30;
const CACHE_TTL = 30;

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Synthèse cloisonnée à la structure de l'utilisateur. */
  async getSummary(organizationId: string): Promise<DashboardData> {
    const cacheKey = `${CACHE_KEY}:${organizationId}`;
    const cached = await this.redis.getJson<DashboardData>(cacheKey);
    if (cached) return cached;
    const data = await this.compute(organizationId);
    await this.redis.setJson(cacheKey, data, CACHE_TTL);
    return data;
  }

  private async compute(organizationId: string): Promise<DashboardData> {
    const inOrg = { campaign: { organizationId } };
    const [campaigns, entries, matched, discrepancy, openDiscrepancies, activeAlerts] =
      await Promise.all([
        this.prisma.campaign.count({ where: { organizationId } }),
        this.prisma.ledgerEntry.count({
          where: { status: { not: 'STAGED' }, ...inOrg },
        }),
        this.prisma.ledgerEntry.count({ where: { status: 'MATCHED', ...inOrg } }),
        this.prisma.ledgerEntry.count({
          where: { status: 'DISCREPANCY', ...inOrg },
        }),
        this.prisma.campaignDiscrepancy.count({ where: inOrg }),
        this.prisma.alert.count({ where: { status: 'OPEN', ...inOrg } }),
      ]);

    // Transactions de la structure (côté gauche) : c'est là que figure le moyen
    // de paiement ; les lignes de règlement des partenaires n'en portent pas.
    const volumeRows = await this.prisma.$queryRaw<
      Array<{ paymentMethod: string; count: bigint; amount: bigint }>
    >(Prisma.sql`
      SELECT COALESCE(e."paymentMethod", ${NO_PAYMENT_METHOD_LABEL}) AS "paymentMethod",
             COUNT(*)::bigint AS count,
             COALESCE(SUM(e."amount"),0)::bigint AS amount
      FROM "LedgerEntry" e
      JOIN "Campaign" c ON c."id" = e."campaignId"
      WHERE e."status" <> 'STAGED' AND e."side" = 'LEFT'
        AND c."organizationId" = ${organizationId}
      GROUP BY 1
      ORDER BY amount DESC
      LIMIT 8
    `);

    const discByType = await this.prisma.campaignDiscrepancy.groupBy({
      by: ['type'],
      where: inOrg,
      _count: true,
    });
    const alertSev = await this.prisma.alert.groupBy({
      by: ['severity'],
      where: { status: 'OPEN', ...inOrg },
      _count: true,
    });
    const campStatus = await this.prisma.campaign.groupBy({
      by: ['status'],
      where: { organizationId },
      _count: true,
    });

    const refundGroups = await this.prisma.campaignDiscrepancy.groupBy({
      by: ['refundMethod'],
      where: { status: 'RESOLVED', refundMethod: { not: null }, ...inOrg },
      _count: true,
      _sum: { refundAmount: true },
    });
    const refundByMethod = refundGroups.map((g) => ({
      method: g.refundMethod as string,
      count: g._count,
      amount: (g._sum.refundAmount ?? 0n).toString(),
    }));

    // Même définition du dû que l'onglet Versements : lignes partenaire
    // rapprochées, ou en écart de frais seulement (barème connu).
    const dueRows = await this.prisma.$queryRaw<Array<{ due: bigint }>>(Prisma.sql`
      SELECT COALESCE(SUM(le."amount"), 0)::bigint AS due
      FROM "LedgerEntry" le
      JOIN "Campaign" c ON c."id" = le."campaignId"
      WHERE c."organizationId" = ${organizationId}
        AND le."side" = 'RIGHT'
        AND (
          le."status" = 'MATCHED'
          OR (
            le."status" = 'DISCREPANCY'
            AND EXISTS (
              SELECT 1 FROM "CampaignDiscrepancy" cd
              WHERE cd."rightEntryId" = le."id" AND cd."type" = 'FEES'
            )
          )
        )
    `);
    const receiptDays = await this.prisma.$queryRaw<
      Array<{ day: string; amount: bigint }>
    >(Prisma.sql`
      SELECT to_char(date_trunc('day', r."receivedAt"), 'YYYY-MM-DD') AS day,
             COALESCE(SUM(r."amount"), 0)::bigint AS amount
      FROM "PartnerSettlementReceipt" r
      JOIN "Campaign" c ON c."id" = r."campaignId"
      WHERE c."organizationId" = ${organizationId}
      GROUP BY 1
      ORDER BY 1
    `);
    const due = dueRows[0]?.due ?? 0n;
    let cumulative = 0n;
    const settlementSeries = receiptDays.map((d) => {
      cumulative += d.amount;
      return {
        date: d.day,
        received: cumulative.toString(),
        outstanding: (due - cumulative).toString(),
      };
    });
    const received = cumulative;

    const denom = matched + discrepancy;
    return {
      generatedAt: new Date().toISOString(),
      totals: {
        campaigns,
        entries,
        matched,
        discrepancy,
        matchRate: denom > 0 ? matched / denom : 0,
      },
      volumeByPaymentMethod: volumeRows.map((r) => ({
        paymentMethod: r.paymentMethod,
        count: Number(r.count),
        amount: r.amount.toString(),
      })),
      openDiscrepancies,
      discrepancyByType: discByType.map((d) => ({ type: d.type, count: d._count })),
      activeAlerts,
      alertsBySeverity: alertSev.map((a) => ({
        severity: a.severity,
        count: a._count,
      })),
      campaignsByStatus: campStatus.map((c) => ({
        status: c.status,
        count: c._count,
      })),
      refunds: {
        count: refundByMethod.reduce((n, r) => n + r.count, 0),
        amount: refundByMethod.reduce((n, r) => n + BigInt(r.amount), 0n).toString(),
        byMethod: refundByMethod,
      },
      settlements: {
        due: due.toString(),
        received: received.toString(),
        outstanding: (due - received).toString(),
        rate: due > 0n ? Math.min(1, Number((received * 10000n) / due) / 10000) : 0,
        series: settlementSeries.slice(-SERIES_MAX_POINTS),
      },
    };
  }
}
