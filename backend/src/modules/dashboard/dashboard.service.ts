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
}

const CACHE_KEY = 'dashboard:summary:v2';
const CACHE_TTL = 30;

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getSummary(): Promise<DashboardData> {
    const cached = await this.redis.getJson<DashboardData>(CACHE_KEY);
    if (cached) return cached;
    const data = await this.compute();
    await this.redis.setJson(CACHE_KEY, data, CACHE_TTL);
    return data;
  }

  private async compute(): Promise<DashboardData> {
    const [campaigns, entries, matched, discrepancy, openDiscrepancies, activeAlerts] =
      await Promise.all([
        this.prisma.campaign.count(),
        this.prisma.ledgerEntry.count({ where: { status: { not: 'STAGED' } } }),
        this.prisma.ledgerEntry.count({ where: { status: 'MATCHED' } }),
        this.prisma.ledgerEntry.count({ where: { status: 'DISCREPANCY' } }),
        this.prisma.campaignDiscrepancy.count(),
        this.prisma.alert.count({ where: { status: 'OPEN' } }),
      ]);

    const volumeRows = await this.prisma.$queryRaw<
      Array<{ category: string | null; count: bigint; amount: bigint }>
    >(Prisma.sql`
      SELECT COALESCE("category", 'Sans catégorie') AS category,
             COUNT(*)::bigint AS count,
             COALESCE(SUM("amount"),0)::bigint AS amount
      FROM "LedgerEntry"
      WHERE "status" <> 'STAGED'
      GROUP BY "category"
      ORDER BY count DESC
      LIMIT 8
    `);

    const discByType = await this.prisma.campaignDiscrepancy.groupBy({
      by: ['type'],
      _count: true,
    });
    const alertSev = await this.prisma.alert.groupBy({
      by: ['severity'],
      where: { status: 'OPEN' },
      _count: true,
    });
    const campStatus = await this.prisma.campaign.groupBy({
      by: ['status'],
      _count: true,
    });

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
    };
  }
}
