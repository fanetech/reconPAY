import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AlertScope, AlertSeverity, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  CampaignIndicators,
  IndicatorsService,
NO_PAYMENT_METHOD_LABEL,
} from '../indicators/indicators.service';
import { PartnerSettlementService } from '../campaign/partner-settlement.service';
import { AlertNotificationService } from '../notifications/alert-notification.service';
import { IndicatorHistoryService } from '../indicators/indicator-history.service';
import {
  ALERT_RULES_CONFIG_KEY,
  ALERT_RULES_DESCRIPTION,
  AlertRule,
  DEFAULT_ALERT_RULES,
  DEFAULT_MIN_SAMPLES,
  adaptiveThreshold,
  compare,
  explain,
} from './alert-rules';

/**
 * Moteur d'alertes par règles/seuils : parcourt les indicateurs calculés et
 * déclenche une Alert quand une règle est satisfaite. Les seuils sont lus
 * depuis RuleConfig (paramétrables sans code, ENF-15). RG-10 : le moteur
 * détecte et alerte, il ne prend AUCUNE action corrective automatique.
 */

interface Candidate {
  scope: AlertScope;
  targetId: string;
  rule: AlertRule;
  observed: number;
  category?: string;
  // Renseigné quand le seuil a été calibré sur l'historique : sert à
  // expliquer l'alerte et à tracer le calcul dans son contexte.
  calibration?: Calibration;
}

/** Seuil calibré sur l'historique, avec les éléments qui l'ont produit. */
interface Calibration {
  threshold: number;
  median: number;
  mad: number;
  samples: number;
}

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  CRITICAL: 0,
  WARNING: 1,
  INFO: 2,
};

@Injectable()
export class AlertEvaluatorService {
  private readonly logger = new Logger(AlertEvaluatorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly indicators: IndicatorsService,
    private readonly settlements: PartnerSettlementService,
    private readonly notifications: AlertNotificationService,
    private readonly history: IndicatorHistoryService,
  ) {}

  /**
   * Seuil effectif d'une règle pour une cible donnée.
   *
   * En mode FIXED — le défaut — c'est le seuil saisi. En mode ADAPTIVE, il
   * est calibré sur l'historique de la métrique, avec repli sur le seuil
   * saisi si la série est trop courte pour être représentative : un seuil
   * calculé sur trois relevés serait plus arbitraire que le seuil métier.
   */
  private async resolveThreshold(
    campaignId: string,
    rule: AlertRule,
    targetId: string | null,
  ): Promise<{ threshold: number; calibration?: Calibration }> {
    if (rule.mode !== 'ADAPTIVE') return { threshold: rule.threshold };

    const stats = await this.history.stats(campaignId, rule.metric, targetId);
    const minSamples = rule.minSamples ?? DEFAULT_MIN_SAMPLES;
    if (!stats || stats.count < minSamples) {
      return { threshold: rule.threshold };
    }

    const threshold = adaptiveThreshold(rule, stats.median, stats.mad);
    return {
      threshold,
      calibration: {
        threshold,
        median: stats.median,
        mad: stats.mad,
        samples: stats.count,
      },
    };
  }

  /** Règles de la structure depuis RuleConfig ; crée l'entrée par défaut si absente. */
  async loadRules(organizationId: string): Promise<AlertRule[]> {
    const row = await this.prisma.ruleConfig.findUnique({
      where: {
        organizationId_key: { organizationId, key: ALERT_RULES_CONFIG_KEY },
      },
    });
    if (row) return row.value as unknown as AlertRule[];
    const created = await this.prisma.ruleConfig.create({
      data: {
        organizationId,
        key: ALERT_RULES_CONFIG_KEY,
        value: DEFAULT_ALERT_RULES as unknown as Prisma.InputJsonValue,
        description: ALERT_RULES_DESCRIPTION,
      },
    });
    return created.value as unknown as AlertRule[];
  }

  /**
   * Évalue les règles sur les indicateurs (recalculés) d'une campagne et
   * matérialise les alertes. Idempotent : les alertes OUVERTES de la campagne
   * sont recalculées ; les alertes qualifiées sont conservées.
   */
  async evaluate(campaignId: string): Promise<{ created: number }> {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, organizationId: true },
    });
    if (!campaign) throw new NotFoundException('Campagne introuvable.');

    // Une campagne sans données chargées des deux côtés n'a par construction
    // pas encore pu être rapprochée : autoMatchRate vaut 0 faute de
    // dénominateur, ce qui déclencherait une alerte CRITICAL trompeuse
    // (« le rapprochement échoue » alors qu'il n'a simplement pas commencé).
    // On n'évalue donc aucune règle tant que gauche ET droite n'ont pas
    // chacune au moins une ligne au-delà du staging (validée dans le
    // registre actif). Les alertes OPEN déjà créées à tort (avant ce
    // correctif, ou après un retrait de source) sont purgées comme un
    // recalcul normal le ferait — seules les alertes qualifiées survivent.
    const hasData = await this.hasDataBothSides(campaignId);
    if (!hasData) {
      await this.prisma.alert.deleteMany({ where: { campaignId, status: 'OPEN' } });
      return { created: 0 };
    }

    const [rules, ind] = await Promise.all([
      this.loadRules(campaign.organizationId),
      this.indicators.refresh(campaignId),
    ]);

    // 1. Conditions satisfaites (avec fenêtre de persistance éventuelle).
    const raw: Candidate[] = [];
    for (const rule of rules) {
      raw.push(...(await this.evaluateRule(rule, ind, campaignId)));
    }
    const candidates: Candidate[] = [];
    for (const c of raw) {
      if (await this.persistedLongEnough(campaignId, c)) candidates.push(c);
    }

    // 2. Une seule alerte par (scope, cible, métrique) : la plus critique.
    const byKey = new Map<string, Candidate>();
    for (const c of candidates) {
      const key = `${c.scope}:${c.targetId}:${c.rule.metric}`;
      const prev = byKey.get(key);
      if (!prev || SEVERITY_RANK[c.rule.severity] < SEVERITY_RANK[prev.rule.severity]) {
        byKey.set(key, c);
      }
    }

    // 3. Recalcul propre : on remplace les alertes encore OUVERTES ; toute
    //    alerte portant une décision humaine est conservée telle quelle.
    await this.prisma.alert.deleteMany({ where: { campaignId, status: 'OPEN' } });

    // Ne pas recréer d'alerte sur une cible déjà qualifiée. RESOLVED et
    // FALSE_POSITIVE en font partie : une fois qu'un humain a tranché, la
    // cible reste muette sur cette métrique même si la condition demeure
    // vraie — sans quoi la ligne résolue serait aussitôt doublée d'une
    // nouvelle alerte ouverte à chaque évaluation.
    const active = await this.prisma.alert.findMany({
      where: {
        campaignId,
        status: {
          in: ['CONFIRMED', 'WATCHING', 'ESCALATED', 'RESOLVED', 'FALSE_POSITIVE'],
        },
      },
      select: { scope: true, targetId: true, metric: true },
    });
    const activeKeys = new Set(
      active.map((a) => `${a.scope}:${a.targetId}:${a.metric}`),
    );

    let created = 0;
    for (const [key, c] of byKey) {
      if (activeKeys.has(key)) continue;
      const alert = await this.prisma.alert.create({
        data: {
          campaignId,
          scope: c.scope,
          targetId: c.targetId,
          metric: c.rule.metric,
          severity: c.rule.severity,
          context: {
            metric: c.rule.metric,
            operator: c.rule.operator,
            // Seuil réellement appliqué (calibré en mode adaptatif).
            threshold: c.calibration?.threshold ?? c.rule.threshold,
            mode: c.rule.mode ?? 'FIXED',
            ...(c.calibration
              ? {
                  calibration: {
                    median: c.calibration.median,
                    mad: c.calibration.mad,
                    samples: c.calibration.samples,
                    k: c.rule.k ?? undefined,
                    fixedThreshold: c.rule.threshold,
                  },
                }
              : {}),
            observed: c.observed,
            windowMinutes: c.rule.windowMinutes ?? 0,
            category: c.category ?? null,
            explanation: explain(c.rule, c.observed, c.category, c.calibration),
            ...(c.rule.metric === 'partnerOutstandingDays' ||
            c.rule.metric === 'partnerOutstandingAmount'
              ? { sourceLabel: c.category }
              : {}),
          } as Prisma.InputJsonValue,
        },
      });
      created++;
      // Notification email (RG-10 : simple relais). Un échec ici ne doit
      // jamais interrompre l'évaluation des autres alertes.
      try {
        await this.notifications.notifyIfDue(alert, campaign.organizationId, c.rule);
      } catch (e) {
        this.logger.warn(
          `Notification échouée pour l'alerte ${alert.id}: ${e instanceof Error ? e.message : e}`,
        );
      }
    }

    this.logger.log(`Évaluation campagne ${campaignId}: ${created} alerte(s).`);
    return { created };
  }

  /**
   * Vrai si la campagne a au moins une ligne validée (statut au-delà du
   * staging) de chaque côté, gauche ET droite. Une source uploadée mais pas
   * encore « Valider le chargement » reste en STAGED — elle ne compte pas :
   * tant qu'un côté est vide, aucun rapprochement n'a pu être tenté et les
   * indicateurs qui en dépendent (autoMatchRate, taux d'échec par moyen de paiement…)
   * n'ont pas de sens à évaluer.
   */
  private async hasDataBothSides(campaignId: string): Promise<boolean> {
    const [left, right] = await Promise.all([
      this.prisma.ledgerEntry.count({
        where: { campaignId, side: 'LEFT', status: { not: 'STAGED' } },
      }),
      this.prisma.ledgerEntry.count({
        where: { campaignId, side: 'RIGHT', status: { not: 'STAGED' } },
      }),
    ]);
    return left > 0 && right > 0;
  }

  /** Applique une règle aux indicateurs → candidats (0, 1 ou N par catégorie/source). */
  private async evaluateRule(
    rule: AlertRule,
    ind: CampaignIndicators,
    campaignId: string,
  ): Promise<Candidate[]> {
    if (rule.metric === 'failureRateByPaymentMethod') {
      // Le calibrage est propre à chaque moyen de paiement : ce qui est
      // normal pour Orange Money ne l'est pas pour Moov Money. Les lignes
      // sans moyen de paiement renseigné ne forment pas un moyen de paiement.
      const out: Candidate[] = [];
      for (const p of ind.volumeByPaymentMethod) {
        if (p.paymentMethod === NO_PAYMENT_METHOD_LABEL) continue;
        const { threshold, calibration } = await this.resolveThreshold(
          campaignId,
          rule,
          p.paymentMethod,
        );
        if (!compare(p.failureRate, rule.operator, threshold)) continue;
        out.push({
          scope: AlertScope.PAYMENT_METHOD,
          targetId: p.paymentMethod,
          rule,
          observed: p.failureRate,
          category: p.paymentMethod,
          calibration,
        });
      }
      return out;
    }

    if (rule.metric === 'partnerOutstandingDays') {
      const balances = await this.settlements.listBalances(campaignId);
      return balances
        .filter((b) => compare(b.outstandingDays, rule.operator, rule.threshold))
        .map((b) => ({
          scope: AlertScope.SOURCE,
          targetId: b.sourceId,
          rule,
          observed: b.outstandingDays,
          category: b.sourceLabel, // porte le libellé lisible du partenaire
        }));
    }

    // Montant restant dû par partenaire. `outstanding` est un BigInt
    // sérialisé : converti en Number pour la comparaison au seuil (les
    // montants FCFA restent très en deçà de la limite de précision).
    if (rule.metric === 'partnerOutstandingAmount') {
      const balances = await this.settlements.listBalances(campaignId);
      return balances
        .map((b) => ({ balance: b, amount: Number(b.outstanding) }))
        .filter(({ amount }) => compare(amount, rule.operator, rule.threshold))
        .map(({ balance, amount }) => ({
          scope: AlertScope.SOURCE,
          targetId: balance.sourceId,
          rule,
          observed: amount,
          category: balance.sourceLabel,
        }));
    }

    const value =
      rule.metric === 'autoMatchRate'
        ? ind.autoMatchRate
        : rule.metric === 'openDiscrepancies'
          ? ind.openDiscrepancies
          : ind.avgLatencyDays;
    if (value === null || value === undefined) return [];
    // Portée campagne : la série est historisée sans cible (targetId null).
    const { threshold, calibration } = await this.resolveThreshold(
      campaignId,
      rule,
      null,
    );
    if (!compare(value, rule.operator, threshold)) return [];
    return [
      {
        scope: AlertScope.CAMPAIGN,
        targetId: ind.campaignId,
        rule,
        observed: value,
        calibration,
      },
    ];
  }

  /**
   * Fenêtre de persistance : la condition doit rester vraie pendant
   * `windowMinutes` (première observation mémorisée dans Redis) avant de
   * déclencher. Sans fenêtre — ou si Redis est indisponible — déclenchement
   * immédiat (dégradation gracieuse).
   */
  private async persistedLongEnough(
    campaignId: string,
    c: Candidate,
  ): Promise<boolean> {
    const windowMs = (c.rule.windowMinutes ?? 0) * 60_000;
    if (windowMs <= 0) return true;

    const key = `alerting:firstSeen:${campaignId}:${c.scope}:${c.targetId}:${c.rule.metric}:${c.rule.operator}:${c.rule.threshold}`;
    const firstSeen = await this.redis.getJson<number>(key);
    const now = Date.now();
    if (firstSeen === null) {
      // Première observation : on mémorise (TTL généreux) sans déclencher.
      await this.redis.setJson(key, now, Math.ceil((windowMs / 1000) * 4));
      return false;
    }
    return now - firstSeen >= windowMs;
  }

  /** Évaluation planifiée pour toutes les campagnes ayant des données. */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async scheduled(): Promise<void> {
    try {
      const campaigns = await this.prisma.campaign.findMany({
        where: { entries: { some: { status: { not: 'STAGED' } } } },
        select: { id: true },
      });
      for (const c of campaigns) {
        await this.evaluate(c.id);
      }
    } catch (e) {
      this.logger.error(
        `Échec de l'évaluation planifiée: ${e instanceof Error ? e.message : e}`,
      );
    }
  }
}
