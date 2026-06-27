import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AlertScope,
  AlertSeverity,
  AlertStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AiClientService, ChannelPoint, Severity } from '../../ai/ai-client.service';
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
    // Idempotence : on repart d'un état propre en supprimant les alertes encore
    // OUVERTES (non qualifiées). Les alertes déjà qualifiées (CONFIRMED /
    // FALSE_POSITIVE / WATCHING) sont conservées pour la traçabilité (RG-12).
    await this.prisma.alert.deleteMany({ where: { status: 'OPEN' } });

    let created = 0;
    created += await this.detectChannels();
    created += await this.detectMerchants();
    this.logger.log(`Détection terminée: ${created} alerte(s) créée(s).`);
    return { created };
  }

  // Détection « canal » → par catégorie du canevas (LedgerEntry.category).
  private async detectChannels(): Promise<number> {
    const cats = await this.prisma.ledgerEntry.findMany({
      where: { category: { not: null }, status: { not: 'STAGED' } },
      distinct: ['category'],
      select: { category: true },
    });
    let created = 0;

    for (const { category } of cats) {
      if (!category) continue;
      const series = await this.hourlyVolumeSeries(category);
      if (series.length < 5) continue;

      const result = await this.ai.detectChannel(category, 'volume', series);
      if (!result || !result.is_anomaly) continue;

      await this.createAlert({
        scope: AlertScope.CHANNEL,
        targetId: category,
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

  // Détection « marchand » → par contrepartie du canevas (LedgerEntry.counterparty).
  private async detectMerchants(): Promise<number> {
    const parties = await this.prisma.ledgerEntry.findMany({
      where: { counterparty: { not: null }, status: { not: 'STAGED' } },
      distinct: ['counterparty'],
      select: { counterparty: true },
    });
    let created = 0;

    for (const { counterparty } of parties) {
      if (!counterparty) continue;
      const features = await this.merchantFeatures(counterparty);
      if (!features) continue;

      const result = await this.ai.detectMerchant({
        merchant_id: counterparty,
        ...features,
      });
      if (!result || !result.is_anomaly) continue;

      await this.createAlert({
        scope: AlertScope.MERCHANT,
        targetId: counterparty,
        metric: 'profile',
        severity: this.mapSeverity(result.severity),
        score: result.score,
        context: {
          merchantExternalId: counterparty,
          features,
          explanation: result.explanation,
        },
      });
      created++;
    }
    return created;
  }

  /** Série de volume horaire pour une catégorie (canevas). */
  private async hourlyVolumeSeries(category: string): Promise<ChannelPoint[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{ bucket: Date; count: bigint }>
    >(Prisma.sql`
      SELECT date_trunc('hour', "valueDate") AS bucket, COUNT(*)::bigint AS count
      FROM "LedgerEntry"
      WHERE "category" = ${category} AND "status" <> 'STAGED'
      GROUP BY bucket
      ORDER BY bucket ASC
    `);
    return rows.map((r) => ({
      timestamp: r.bucket.toISOString(),
      value: Number(r.count),
    }));
  }

  /** Features agrégées d'une contrepartie pour l'Isolation Forest. */
  private async merchantFeatures(counterparty: string): Promise<{
    volume: number;
    avg_amount: number;
    distinct_customers: number;
    night_ratio: number;
  } | null> {
    const rows = await this.prisma.$queryRaw<
      Array<{ volume: bigint; avg_amount: number | null; night: bigint }>
    >(Prisma.sql`
      SELECT
        COUNT(*)::bigint AS volume,
        AVG("amount")::float AS avg_amount,
        COUNT(*) FILTER (WHERE EXTRACT(HOUR FROM "valueDate") < 6)::bigint AS night
      FROM "LedgerEntry"
      WHERE "counterparty" = ${counterparty} AND "status" <> 'STAGED'
    `);
    const r = rows[0];
    if (!r || Number(r.volume) === 0) return null;
    const volume = Number(r.volume);
    return {
      volume,
      avg_amount: r.avg_amount ?? 0,
      distinct_customers: volume,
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

  /**
   * Réentraînement du modèle marchand à partir du feedback humain (RG-12).
   * Les alertes marchand qualifiées FALSE_POSITIVE sont des profils jugés
   * normaux par l'humain : on réinjecte leurs features comme exemples
   * « normaux » pour que l'IA cesse de les signaler. Le service IA ré-entraîne
   * et recharge son modèle. RG-10 : agit sur le modèle, pas sur les données.
   */
  async retrain(): Promise<{
    retrained: boolean;
    falsePositivesUsed: number;
    trainingSize: number;
  }> {
    const falsePositives = await this.prisma.alert.findMany({
      where: { scope: AlertScope.MERCHANT, status: AlertStatus.FALSE_POSITIVE },
      select: { context: true },
    });

    const order = ['volume', 'avg_amount', 'distinct_customers', 'night_ratio'];
    const samples: number[][] = [];
    for (const fp of falsePositives) {
      const feats = (fp.context as { features?: Record<string, number> })?.features;
      if (!feats) continue;
      samples.push(order.map((k) => Number(feats[k] ?? 0)));
    }

    const res = await this.ai.retrainMerchant(samples);
    if (!res) {
      return { retrained: false, falsePositivesUsed: samples.length, trainingSize: 0 };
    }
    this.logger.log(
      `Réentraînement marchand: ${samples.length} faux positifs réinjectés, ${res.training_size} exemples.`,
    );
    return {
      retrained: res.retrained,
      falsePositivesUsed: samples.length,
      trainingSize: res.training_size,
    };
  }
}
