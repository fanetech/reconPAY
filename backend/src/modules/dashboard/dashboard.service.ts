import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

export interface DashboardData {
  generatedAt: string;
  totals: {
    transactions: number;
    matched: number;
    pending: number;
    discrepancy: number;
    matchRate: number;
  };
  volumeByChannel: Array<{ channel: string; count: number; amount: string }>;
  openDiscrepancies: number;
  discrepancyByType: Array<{ type: string; count: number }>;
  activeAlerts: number;
  alertsBySeverity: Array<{ severity: string; count: number }>;
  channelHealth: Array<{ channel: string; status: string }>;
}

const CACHE_KEY = 'dashboard:summary';
const CACHE_TTL = 30; // secondes (ENF-03 : rafraîchissement ≤ 1 min)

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
    const [
      transactions,
      matched,
      pending,
      discrepancy,
      openDiscrepancies,
      activeAlerts,
    ] = await Promise.all([
      this.prisma.transaction.count(),
      this.prisma.transaction.count({
        where: { reconciliationStatus: 'MATCHED' },
      }),
      this.prisma.transaction.count({
        where: { reconciliationStatus: 'PENDING' },
      }),
      this.prisma.transaction.count({
        where: { reconciliationStatus: 'DISCREPANCY' },
      }),
      this.prisma.discrepancy.count({
        where: { status: { in: ['OPEN', 'IN_PROGRESS', 'ESCALATED', 'TO_ADJUST'] } },
      }),
      this.prisma.alert.count({ where: { status: 'OPEN' } }),
    ]);

    const volumeRows = await this.prisma.$queryRaw<
      Array<{ channel: string; count: bigint; amount: bigint }>
    >(Prisma.sql`
      SELECT c.code AS channel, COUNT(t.id)::bigint AS count, COALESCE(SUM(t.amount),0)::bigint AS amount
      FROM "Channel" c
      LEFT JOIN "Transaction" t ON t."channelId" = c.id
      GROUP BY c.code
      ORDER BY count DESC
    `);

    const discTypeRows = await this.prisma.discrepancy.groupBy({
      by: ['type'],
      _count: true,
    });

    const alertSevRows = await this.prisma.alert.groupBy({
      by: ['severity'],
      where: { status: 'OPEN' },
      _count: true,
    });

    // Santé canal : DEGRADED s'il existe une alerte canal critique ouverte.
    const criticalChannelAlerts = await this.prisma.alert.findMany({
      where: { scope: 'CHANNEL', status: 'OPEN', severity: 'CRITICAL' },
      select: { context: true },
    });
    const degradedChannels = new Set(
      criticalChannelAlerts
        .map((a) => (a.context as { channelCode?: string })?.channelCode)
        .filter(Boolean) as string[],
    );

    const matchRate = transactions > 0 ? matched / transactions : 0;

    return {
      generatedAt: new Date().toISOString(),
      totals: { transactions, matched, pending, discrepancy, matchRate },
      volumeByChannel: volumeRows.map((r) => ({
        channel: r.channel,
        count: Number(r.count),
        amount: r.amount.toString(),
      })),
      openDiscrepancies,
      discrepancyByType: discTypeRows.map((d) => ({
        type: d.type,
        count: d._count,
      })),
      activeAlerts,
      alertsBySeverity: alertSevRows.map((a) => ({
        severity: a.severity,
        count: a._count,
      })),
      channelHealth: volumeRows.map((r) => ({
        channel: r.channel,
        status: degradedChannels.has(r.channel) ? 'DEGRADED' : 'OK',
      })),
    };
  }
}
