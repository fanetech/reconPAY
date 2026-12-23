import { AlertSeverity, Role } from '@prisma/client';

/**
 * Règles d'alerte par seuils, stockées dans RuleConfig (clé `alerting.rules`)
 * et paramétrables SANS modification du code (ENF-15) via l'écran Admin.
 */

export type AlertOperator = 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ';

/** Métriques évaluables (produites par le moteur d'indicateurs). */
export type AlertMetric =
  | 'autoMatchRate' // taux de rapprochement auto de la campagne [0..1]
  | 'failureRateByPaymentMethod' // taux d'échec par moyen de paiement [0..1]
  | 'openDiscrepancies' // nombre d'écarts ouverts
  | 'avgLatencyDays' // latence moyenne gauche↔droite (jours)
  | 'partnerOutstandingDays' // retard (jours) sur le reste à recevoir d'un partenaire (source RIGHT)
  | 'partnerOutstandingAmount'; // montant non versé (FCFA) restant dû par un partenaire

/**
 * Mode de détermination du seuil.
 * - FIXED : le seuil métier saisi par l'administrateur (comportement par
 *   défaut, et le seul qui exprime une exigence réglementaire ou
 *   contractuelle — « un taux d'échec > 20 % est inacceptable »).
 * - ADAPTIVE : seuil calibré sur l'historique de la métrique
 *   (médiane ± k·MAD). Répond à la limite du seuil fixe : ce qui est
 *   « normal » dépend du canal, du partenaire et de la période.
 */
export type ThresholdMode = 'FIXED' | 'ADAPTIVE';

export interface AlertRule {
  metric: AlertMetric;
  operator: AlertOperator;
  threshold: number;
  severity: AlertSeverity;
  // Absent = FIXED : les règles créées avant l'ajout du mode adaptatif
  // conservent exactement leur comportement.
  mode?: ThresholdMode;
  // Sensibilité du calibrage (nombre de MAD autour de la médiane). Plus k
  // est grand, plus il faut s'écarter de l'ordinaire pour déclencher.
  // Valeur usuelle : 3.
  k?: number;
  // En deçà de ce nombre de relevés, l'historique n'est pas jugé
  // représentatif : repli sur `threshold` (le seuil fixe fait garde-fou).
  minSamples?: number;
  // Fenêtre de persistance (minutes) : la condition doit rester vraie pendant
  // cette durée avant de déclencher (0 ou absent = immédiat).
  windowMinutes?: number;
  // Destinataires email pour CETTE règle précise. Absent/vide = suit le
  // mapping par défaut selon la criticité (rétrocompatible avec les règles
  // déjà en base créées avant l'ajout de ce champ).
  recipientRoles?: Role[];
}

export const ALERT_RULES_CONFIG_KEY = 'alerting.rules';

export const ALERT_RULES_DESCRIPTION =
  "Règles d'alerte par seuils : métrique, opérateur (GT/GTE/LT/LTE/EQ), seuil, criticité, fenêtre en minutes. Mode FIXED (seuil saisi) ou ADAPTIVE (seuil calibré sur l'historique : médiane ± k·MAD, repli sur le seuil saisi si l'historique est insuffisant). Évaluées par campagne sur les indicateurs calculés.";

/** Valeurs de calibrage par défaut quand la règle ne les précise pas. */
export const DEFAULT_ADAPTIVE_K = 3;
export const DEFAULT_MIN_SAMPLES = 10;

/**
 * Seuil calibré sur l'historique. Le sens de l'écart suit l'opérateur : une
 * règle qui se déclenche « au-dessus » (GT/GTE) borne par le haut, une règle
 * qui se déclenche « en-dessous » (LT/LTE) borne par le bas.
 *
 * MAD plutôt qu'écart-type : une poignée de valeurs aberrantes — ce que l'on
 * cherche précisément à détecter — ferait exploser un écart-type et rendrait
 * le seuil inopérant.
 */
export function adaptiveThreshold(
  rule: AlertRule,
  median: number,
  mad: number,
): number {
  const k = rule.k ?? DEFAULT_ADAPTIVE_K;
  const margin = k * mad;
  return rule.operator === 'LT' || rule.operator === 'LTE'
    ? median - margin
    : median + margin;
}

/**
 * Préférences de notification email sur alertes (ENF-15 : paramétrable sans
 * code). `enabled` coupe tout envoi (dégradation gracieuse, ex. si aucun
 * serveur SMTP n'est configuré). `reminderHours` : délai avant un nouveau
 * rappel par email tant qu'une alerte reste OPEN (non qualifiée).
 */
export interface NotificationConfig {
  enabled: boolean;
  reminderHours: number;
}

export const NOTIFICATION_CONFIG_KEY = 'alerting.notifications';

export const NOTIFICATION_CONFIG_DESCRIPTION =
  "Notifications email sur alertes : activation, délai de rappel (heures) tant qu'une alerte reste ouverte. INFO ne notifie jamais ; WARNING notifie analystes/superviseurs ; CRITICAL notifie en plus les administrateurs.";

export const DEFAULT_NOTIFICATION_CONFIG: NotificationConfig = {
  enabled: true,
  reminderHours: 24,
};

const RECIPIENTS_WARNING = [Role.ANALYST, Role.SUPERVISOR];
const RECIPIENTS_CRITICAL = [Role.ANALYST, Role.SUPERVISOR, Role.ADMIN];

/** Règles proposées par défaut (modifiables dans Admin → Règles). */
export const DEFAULT_ALERT_RULES: AlertRule[] = [
  { metric: 'autoMatchRate', operator: 'LT', threshold: 0.5, severity: AlertSeverity.CRITICAL, recipientRoles: RECIPIENTS_CRITICAL },
  { metric: 'autoMatchRate', operator: 'LT', threshold: 0.8, severity: AlertSeverity.WARNING, recipientRoles: RECIPIENTS_WARNING },
  { metric: 'failureRateByPaymentMethod', operator: 'GT', threshold: 0.2, severity: AlertSeverity.CRITICAL, recipientRoles: RECIPIENTS_CRITICAL },
  { metric: 'failureRateByPaymentMethod', operator: 'GT', threshold: 0.1, severity: AlertSeverity.WARNING, recipientRoles: RECIPIENTS_WARNING },
  { metric: 'openDiscrepancies', operator: 'GT', threshold: 10, severity: AlertSeverity.WARNING, recipientRoles: RECIPIENTS_WARNING },
  { metric: 'avgLatencyDays', operator: 'GT', threshold: 2, severity: AlertSeverity.INFO, recipientRoles: [] },
  { metric: 'partnerOutstandingDays', operator: 'GT', threshold: 7, severity: AlertSeverity.WARNING, recipientRoles: RECIPIENTS_WARNING },
  { metric: 'partnerOutstandingDays', operator: 'GT', threshold: 15, severity: AlertSeverity.CRITICAL, recipientRoles: RECIPIENTS_CRITICAL },
  { metric: 'partnerOutstandingAmount', operator: 'GT', threshold: 1000000, severity: AlertSeverity.WARNING, recipientRoles: RECIPIENTS_WARNING },
  { metric: 'partnerOutstandingAmount', operator: 'GT', threshold: 5000000, severity: AlertSeverity.CRITICAL, recipientRoles: RECIPIENTS_CRITICAL },
];

export function compare(
  value: number,
  operator: AlertOperator,
  threshold: number,
): boolean {
  switch (operator) {
    case 'GT':
      return value > threshold;
    case 'GTE':
      return value >= threshold;
    case 'LT':
      return value < threshold;
    case 'LTE':
      return value <= threshold;
    case 'EQ':
      return value === threshold;
  }
}

const OPERATOR_LABEL: Record<AlertOperator, string> = {
  GT: '>',
  GTE: '≥',
  LT: '<',
  LTE: '≤',
  EQ: '=',
};

const METRIC_LABEL: Record<AlertMetric, string> = {
  autoMatchRate: 'Taux de rapprochement auto',
  failureRateByPaymentMethod: "Taux d'échec",
  openDiscrepancies: "Écarts ouverts",
  avgLatencyDays: 'Latence moyenne (jours)',
  partnerOutstandingDays: 'Retard de versement partenaire (jours)',
  partnerOutstandingAmount: 'Montant non versé par un partenaire',
};

const isRate = (m: AlertMetric): boolean =>
  m === 'autoMatchRate' || m === 'failureRateByPaymentMethod';

/** Métriques exprimées en FCFA (montants entiers, sans décimales). */
const isAmount = (m: AlertMetric): boolean => m === 'partnerOutstandingAmount';

/** Métriques portant sur un partenaire (source RIGHT) plutôt qu'un moyen de paiement. */
const isPartnerScoped = (m: AlertMetric): boolean =>
  m === 'partnerOutstandingDays' || m === 'partnerOutstandingAmount';

function formatValue(metric: AlertMetric, v: number): string {
  if (isRate(metric)) return `${Math.round(v * 1000) / 10} %`;
  if (isAmount(metric)) return `${Math.round(v).toLocaleString('fr-FR')} FCFA`;
  return String(v);
}

/**
 * Explication lisible d'une alerte (affichée telle quelle dans l'UI).
 *
 * En mode adaptatif, l'explication dit d'où vient le seuil — sinon le
 * caractère explicable du système serait perdu : une valeur calculée qu'on
 * ne peut pas justifier vaut moins qu'un seuil arbitraire assumé.
 */
export function explain(
  rule: AlertRule,
  observed: number,
  category?: string,
  calibration?: { threshold: number; median: number; mad: number; samples: number },
): string {
  const target = category
    ? isPartnerScoped(rule.metric)
      ? ` du partenaire ${category}`
      : ` du moyen de paiement ${category}`
    : '';
  const effective = calibration ? calibration.threshold : rule.threshold;
  const base =
    `${METRIC_LABEL[rule.metric]}${target} à ${formatValue(rule.metric, observed)} ` +
    `(${OPERATOR_LABEL[rule.operator]} seuil ${formatValue(rule.metric, effective)})`;
  const origin = calibration
    ? ` — seuil calibré sur l'historique : médiane ${formatValue(rule.metric, calibration.median)} ` +
      `± ${rule.k ?? DEFAULT_ADAPTIVE_K} × ${formatValue(rule.metric, calibration.mad)} ` +
      `(${calibration.samples} relevés)`
    : '';
  return (
    base + origin + (rule.windowMinutes ? `, persistant depuis ${rule.windowMinutes} min` : '')
  );
}
