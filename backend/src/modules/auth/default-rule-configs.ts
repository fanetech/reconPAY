import { Prisma } from '@prisma/client';
import {
  ALERT_RULES_CONFIG_KEY,
  ALERT_RULES_DESCRIPTION,
  DEFAULT_ALERT_RULES,
} from '../alerting/alert-rules';

/**
 * Règles/seuils créés pour chaque nouvelle structure à son inscription
 * (paramétrables ensuite par son ADMIN, ENF-15).
 */
export const DEFAULT_RULE_CONFIGS: Array<{
  key: string;
  value: Prisma.InputJsonValue;
  description: string;
}> = [
  {
    key: ALERT_RULES_CONFIG_KEY,
    value: DEFAULT_ALERT_RULES as unknown as Prisma.InputJsonValue,
    description: ALERT_RULES_DESCRIPTION,
  },
  {
    key: 'discrepancy.autoEscalationHours',
    value: 48,
    description: "Délai avant escalade automatique d'un écart non traité (RG-09).",
  },
];
