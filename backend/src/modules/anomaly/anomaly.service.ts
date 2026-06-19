import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AlertScope,
  AlertSeverity,
  AlertStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AiClientService, ChannelPoint, Severity } from './ai-client.service';
import { AuthUser } from '../../common/decorators/current-user.decorator';

@Injectable()
export class AnomalyService {
  private readonly logger = new Logger(AnomalyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiClientService,
  ) {}

  private mapSeverity(s: Severity): AlertSeverity {
    return AlertSeverity[s];
  }

  /**
   * Agrège les flux récents, interroge le service IA et stocke les alertes.
   * Détection canal (séries de volume horaire) + marchand (features).
   * RG-10 : aucune action corrective, on alerte seulement.
   */
  async runDetection(): Promise<{ created: number }> {
    let created = 0;
    created += await this.detectChannels();
    created += await this.detectMerchants();
    this.logger.log(`Détection terminée: ${created} alerte(s) créée(s).`);
    return { created };
  }

  private async detectChannels(): Promise<number> {
    const channels = await this.prisma.channel.findMany({
      where: { isActive: true },
      select: { id: true, code: true },
    });
    let created = 0;

    for (const channel of channels) {
      const series = await this.hourlyVolumeSeries(channel.id);
      if (series.length < 5) continue;

      const result = await this.ai.detectChannel(
        channel.code,
        'volume',
        series,
      );
      if (!result || !result.is_anomaly) continue;

      await this.createAlert({
        scope: AlertScope.CHANNEL,
        targetId: channel.id,
        metric: result.metric,
        severity: this.mapSeverity(result.severity),
        score: result.score,
        context: {
          channelCode: result.channel_code,
          observed: result.observed,
          expected: result.expected,
          lower: result.lower,
          upper: result.upper,
          explanation: result.explanation,
          series,
        },
      });
      created++;
    }
    return created;
  }

  private async detectMerchants(): Promise<number> {
    const merchants = await this.prisma.merchant.findMany({
      where: { isActive: true },
      select: { id: true, externalId: true },
    });
    let created = 0;

    for (const m of merchants) {
      const features = await this.merchantFeatures(m.id);
      if (!features) continue;

      const result = await this.ai.detectMerchant({
        merchant_id: m.externalId,
        ...features,
      });
      if (!result || !result.is_anomaly) continue;

      await this.createAlert({
        scope: AlertScope.MERCHANT,
        targetId: m.id,
        metric: 'profile',
        severity: this.mapSeverity(result.severity),
        score: result.score,
        context: {
          merchantExternalId: m.externalId,
          features,
          explanation: result.explanation,
        },
      });
      created++;
    }
    return created;
  }

  /** Série de volume horaire (toutes dates confondues) pour un canal. */
  private async hourlyVolumeSeries(channelId: string): Promise<ChannelPoint[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{ bucket: Date; count: bigint }>
    >(Prisma.sql`
      SELECT date_trunc('hour', "transactionDate") AS bucket, COUNT(*)::bigint AS count
      FROM "Transaction"
      WHERE "channelId" = ${channelId}
      GROUP BY bucket
      ORDER BY bucket ASC
    `);
    return rows.map((r) => ({
      timestamp: r.bucket.toISOString(),
      value: Number(r.count),
    }));
  }

  /** Features agrégées d'un marchand pour l'Isolation Forest. */
  private async merchantFeatures(merchantId: string): Promise<{
    volume: number;
    avg_amount: number;
    distinct_customers: number;
    night_ratio: number;
  } | null> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        volume: bigint;
        avg_amount: number | null;
        night: bigint;
      }>
    >(Prisma.sql`
      SELECT
        COUNT(*)::bigint AS volume,
        AVG("amount")::float AS avg_amount,
        COUNT(*) FILTER (WHERE EXTRACT(HOUR FROM "transactionDate") < 6)::bigint AS night
      FROM "Transaction"
      WHERE "merchantId" = ${merchantId}
    `);
    const r = rows[0];
    if (!r || Number(r.volume) === 0) return null;
    const volume = Number(r.volume);
    return {
      volume,
      avg_amount: r.avg_amount ?? 0,
      distinct_customers: volume, // proxy en l'absence d'identifiant client
      night_ratio: volume > 0 ? Number(r.night) / volume : 0,
    };
  }

  private async createAlert(data: {
    scope: AlertScope;
    targetId: string;
    metric: string;
    severity: AlertSeverity;
    score: number;
    context: Record<string, unknown>;
  }): Promise<void> {
    await this.prisma.alert.create({
      data: {
        ...data,
        context: data.context as Prisma.InputJsonValue,
      },
    });
  }

  // ───────────────────────── Lecture & qualification ─────────────────────────

  /** Liste des alertes triées par criticité puis date (RG-11). */
  async list(status?: AlertStatus) {
    const severityRank = { CRITICAL: 0, WARNING: 1, INFO: 2 };
    const alerts = await this.prisma.alert.findMany({
      where: status ? { status } : {},
      orderBy: { detectedAt: 'desc' },
      take: 200,
    });
    return alerts.sort(
      (a, b) =>
        severityRank[a.severity] - severityRank[b.severity] ||
        b.detectedAt.getTime() - a.detectedAt.getTime(),
    );
  }

  async get(id: string) {
    const alert = await this.prisma.alert.findUnique({ where: { id } });
    if (!alert) throw new NotFoundException(`Alerte ${id} introuvable.`);
    return alert;
  }

  /** Qualification d'une alerte (CU-11, RG-12) : alimente le réentraînement. */
  async qualify(id: string, status: AlertStatus, user: AuthUser) {
    await this.get(id);
    return this.prisma.alert.update({
      where: { id },
      data: { status, qualifiedBy: user.userId },
    });
  }
}
