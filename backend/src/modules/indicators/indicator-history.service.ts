import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { CampaignIndicators, NO_PAYMENT_METHOD_LABEL } from './indicators.service';

/**
 * Historisation des indicateurs : chaque recalcul dépose un relevé horodaté,
 * constituant la série temporelle qui alimente les courbes de tendance et le
 * calibrage des seuils adaptatifs.
 *
 * Sans cette série, un seuil ne peut être qu'arbitraire : on ne sait pas ce
 * qui est « normal » pour une campagne donnée. Ici on garde une trace bornée
 * (fenêtre de rétention) plutôt qu'un historique illimité.
 */

/** Durée de conservation des relevés (jours). Au-delà : purge. */
export const RETENTION_DAYS = 30;

/** Un point de série renvoyé au front pour tracer une courbe. */
export interface SeriePoint {
  capturedAt: string;
  value: number;
}

/** Statistiques robustes d'une série, base du calibrage adaptatif. */
export interface SerieStats {
  count: number;
  median: number;
  /** Median Absolute Deviation — dispersion insensible aux valeurs extrêmes. */
  mad: number;
  min: number;
  max: number;
  last: number | null;
}

/** Médiane d'un échantillon non vide (le tableau est trié sur place). */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * Écart absolu médian : médiane des écarts à la médiane. Préféré à
 * l'écart-type parce qu'une poignée de valeurs aberrantes — précisément ce
 * qu'on cherche à détecter — ne le fait pas exploser.
 */
export function medianAbsoluteDeviation(values: number[]): number {
  const m = median(values);
  return median(values.map((v) => Math.abs(v - m)));
}

@Injectable()
export class IndicatorHistoryService {
  private readonly logger = new Logger(IndicatorHistoryService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Dépose un relevé par métrique évaluable. Les métriques ventilées par
   * canal donnent un relevé par canal (même découpage que le moteur
   * d'alertes, pour que le calibrage porte sur la même population).
   */
  async record(indicators: CampaignIndicators): Promise<number> {
    const capturedAt = new Date();
    const rows: {
      campaignId: string;
      metric: string;
      targetId: string | null;
      value: number;
      capturedAt: Date;
    }[] = [];

    const push = (metric: string, targetId: string | null, value: number) =>
      rows.push({
        campaignId: indicators.campaignId,
        metric,
        targetId,
        value,
        capturedAt,
      });

    // Métriques de portée campagne.
    push('autoMatchRate', null, indicators.autoMatchRate);
    push('openDiscrepancies', null, indicators.openDiscrepancies);
    if (indicators.avgLatencyDays !== null) {
      push('avgLatencyDays', null, indicators.avgLatencyDays);
    }

    // Taux d'échec ventilé par moyen de paiement.
    for (const p of indicators.volumeByPaymentMethod) {
      if (p.paymentMethod === NO_PAYMENT_METHOD_LABEL) continue;
      push('failureRateByPaymentMethod', p.paymentMethod, p.failureRate);
    }

    if (rows.length === 0) return 0;
    await this.prisma.indicatorSnapshot.createMany({ data: rows });
    return rows.length;
  }

  /** Série d'une métrique (et cible) sur une fenêtre glissante, ordre chronologique. */
  async serie(
    campaignId: string,
    metric: string,
    targetId: string | null,
    days = RETENTION_DAYS,
  ): Promise<SeriePoint[]> {
    const since = new Date(Date.now() - days * 86_400_000);
    const rows = await this.prisma.indicatorSnapshot.findMany({
      where: { campaignId, metric, targetId, capturedAt: { gte: since } },
      orderBy: { capturedAt: 'asc' },
      select: { capturedAt: true, value: true },
    });
    return rows.map((r) => ({
      capturedAt: r.capturedAt.toISOString(),
      value: r.value,
    }));
  }

  /**
   * Statistiques robustes d'une série. Renvoie `null` si l'historique est
   * vide : l'appelant décide alors du repli (typiquement le seuil fixe).
   */
  async stats(
    campaignId: string,
    metric: string,
    targetId: string | null,
    days = RETENTION_DAYS,
  ): Promise<SerieStats | null> {
    const points = await this.serie(campaignId, metric, targetId, days);
    if (points.length === 0) return null;
    const values = points.map((p) => p.value);
    return {
      count: values.length,
      median: median(values),
      mad: medianAbsoluteDeviation(values),
      min: Math.min(...values),
      max: Math.max(...values),
      last: values[values.length - 1] ?? null,
    };
  }

  /** Purge des relevés hors fenêtre de rétention (table bornée dans le temps). */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async purge(): Promise<void> {
    try {
      const before = new Date(Date.now() - RETENTION_DAYS * 86_400_000);
      const { count } = await this.prisma.indicatorSnapshot.deleteMany({
        where: { capturedAt: { lt: before } },
      });
      if (count > 0) {
        this.logger.log(`Purge de ${count} relevé(s) antérieur(s) à ${RETENTION_DAYS} jours.`);
      }
    } catch (e) {
      this.logger.error(
        `Échec de la purge des relevés: ${e instanceof Error ? e.message : e}`,
      );
    }
  }
}
