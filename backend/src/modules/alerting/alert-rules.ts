import { AlertSeverity, Role } from '@prisma/client';

/**
 * Règles d'alerte par seuils, stockées dans RuleConfig (clé `alerting.rules`)
 * et paramétrables SANS modification du code (ENF-15) via l'écran Admin.
 */

export type AlertOperator = 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ';

/** Métriques évaluables (produites par le moteur d'indicateurs). */
export type AlertMetric =
  | 'autoMatchRate' // taux de rapprochement auto de la campagne [0..1]
  | 'failureRateByCategory' // taux d'échec par canal/catégorie [0..1]
  | 'openDiscrepancies' // nombre d'écarts ouverts
  | 'avgLatencyDays' // latence moyenne gauche↔droite (jours)
  | 'partnerOutstandingDays' // retard (jours) sur le reste à recevoir d'un partenaire (source RIGHT)
  | 'partnerOutstandingAmount'; // montant non versé (FCFA) restant dû par un partenaire

export interface AlertRule {
  metric: AlertMetric;
  operator: AlertOperator;
  threshold: number;
  severity: AlertSeverity;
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
  "Règles d'alerte par seuils : métrique, opérateur (GT/GTE/LT/LTE/EQ), seuil, criticité, fenêtre en minutes. Évaluées par campagne sur les indicateurs calculés.";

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
  { metric: 'failureRateByCategory', operator: 'GT', threshold: 0.2, severity: AlertSeverity.CRITICAL, recipientRoles: RECIPIENTS_CRITICAL },
  { metric: 'failureRateByCategory', operator: 'GT', threshold: 0.1, severity: AlertSeverity.WARNING, recipientRoles: RECIPIENTS_WARNING },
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
  failureRateByCategory: "Taux d'échec",
  openDiscrepancies: "Écarts ouverts",
  avgLatencyDays: 'Latence moyenne (jours)',
  partnerOutstandingDays: 'Retard de versement partenaire (jours)',
  partnerOutstandingAmount: 'Montant non versé par un partenaire',
};

const isRate = (m: AlertMetric): boolean =>
  m === 'autoMatchRate' || m === 'failureRateByCategory';

/** Métriques exprimées en FCFA (montants entiers, sans décimales). */
const isAmount = (m: AlertMetric): boolean => m === 'partnerOutstandingAmount';

/** Métriques portant sur un partenaire (source RIGHT) plutôt qu'un canal. */
const isPartnerScoped = (m: AlertMetric): boolean =>
  m === 'partnerOutstandingDays' || m === 'partnerOutstandingAmount';

function formatValue(metric: AlertMetric, v: number): string {
  if (isRate(metric)) return `${Math.round(v * 1000) / 10} %`;
  if (isAmount(metric)) return `${Math.round(v).toLocaleString('fr-FR')} FCFA`;
  return String(v);
}

/** Explication lisible d'une alerte (affichée telle quelle dans l'UI). */
export function explain(
  rule: AlertRule,
  observed: number,
  category?: string,
): string {
  const target = category
    ? isPartnerScoped(rule.metric)
      ? ` du partenaire ${category}`
      : ` du canal ${category}`
    : '';
  return (
    `${METRIC_LABEL[rule.metric]}${target} à ${formatValue(rule.metric, observed)} ` +
    `(${OPERATOR_LABEL[rule.operator]} seuil ${formatValue(rule.metric, rule.threshold)})` +
    (rule.windowMinutes ? `, persistant depuis ${rule.windowMinutes} min` : '')
  );
}
