/**
 * Configuration de l'escalade automatique des écarts (RG-09) : « écart non
 * traité au-delà d'un délai configurable → escalade auto au superviseur ».
 *
 * Modélisé et jamais implémenté pour le modèle par campagnes (existait en
 * J3 sur l'ancien modèle `Discrepancy`, retiré à la refonte). Stocké dans
 * `RuleConfig` comme les seuils d'alerte — paramétrable sans code (ENF-15),
 * édition réservée à l'ADMIN via `PATCH /admin/rules/:key`.
 */
export interface DiscrepancyEscalationConfig {
  enabled: boolean;
  /** Délai en heures au-delà duquel un écart OPEN/IN_PROGRESS est escaladé. */
  afterHours: number;
}

export const DISCREPANCY_ESCALATION_CONFIG_KEY = 'discrepancy.escalation';

export const DISCREPANCY_ESCALATION_CONFIG_DESCRIPTION =
  "Escalade automatique des écarts non traités (RG-09) : activation, délai en heures au-delà duquel un écart encore OPEN/IN_PROGRESS est escaladé au superviseur.";

export const DEFAULT_DISCREPANCY_ESCALATION_CONFIG: DiscrepancyEscalationConfig =
  {
    enabled: true,
    afterHours: 48,
  };
