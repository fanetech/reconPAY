import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

export interface DashboardData {
  generatedAt: string;
  totals: {
    campaigns: number;
    entries: number;
    matched: number;
    discrepancy: number;
    matchRate: number;
  };
  volumeByCategory: Array<{ category: string; count: number; amount: string }>;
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
}

const CACHE_KEY = 'dashboard:summary:v3';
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

    const volumeRows = await this.prisma.$queryRaw<
      Array<{ category: string | null; count: bigint; amount: bigint }>
    >(Prisma.sql`
      SELECT COALESCE(e."category", 'Sans catégorie') AS category,
             COUNT(*)::bigint AS count,
             COALESCE(SUM(e."amount"),0)::bigint AS amount
      FROM "LedgerEntry" e
      JOIN "Campaign" c ON c."id" = e."campaignId"
      WHERE e."status" <> 'STAGED' AND c."organizationId" = ${organizationId}
      GROUP BY 1
      ORDER BY count DESC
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
      volumeByCategory: volumeRows.map((r) => ({
        category: r.category ?? 'Sans catégorie',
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
    };
  }
}
