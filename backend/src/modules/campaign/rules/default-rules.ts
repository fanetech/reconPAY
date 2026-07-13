import { CampaignType } from '@prisma/client';

/**
 * Règles de réconciliation paramétrables, portées par la campagne
 * (cf. docs/CONCEPTION-CAMPAGNES.md §3ter). Modifiables à tout moment et lues
 * par le moteur de rapprochement et de suggestions.
 */
export interface MatchingRules {
  // ---- Clé de rapprochement (par côté) ----
  // Colonne(s) source, par côté, servant à calculer la matchingKey à
  // l'import. Si déclarée pour un côté, elle est utilisée : 1) comme clé de
  // rapprochement, 2) comme valeur par défaut du mapping "Référence" proposé
  // à l'upload d'une source de ce côté (modifiable ensuite). Sinon, la clé
  // reste basée sur le mapping "Référence" choisi manuellement.
  matchingKeys: {
    left: string[];
    right: string[];
  };
  /** @deprecated ancien nom de `matchingKeys` (lu en secours). */
  manualKeys?: { left: string[]; right: string[] };
  // Aide au besoin : suggestions d'appariements par similarité (références +
  // montants) sur le résidu non rapproché. L'humain valide (RG-10).
  assist: boolean;
  /** @deprecated ancien nom de `assist` (conservé en lecture). */
  aiAssist?: boolean;

  // ---- Communes à tous les rapprochements ----
  matchKeyFields: string[]; // champs servant de clé de rapprochement
  stripPrefixes: string[]; // préfixes à retirer de la clé (ex. "STL-")
  caseInsensitive: boolean;
  amountTolerance: {
    mode: 'EXACT' | 'FIXED' | 'PERCENT';
    value: number; // FCFA si FIXED, % si PERCENT, ignoré si EXACT
  };
  considerFees: boolean; // comparer brut vs net (RG-02)
  dateWindow: {
    days: number;
    businessDays: boolean;
  };
  cardinality: 'ONE_TO_ONE' | 'ONE_TO_MANY' | 'MANY_TO_ONE';
  uniqueMatch: boolean; // une ligne réconciliée une seule fois (RG-05)

  // ---- Spécifiques (présentes selon le type) ----
  detectDuplicates?: boolean; // TRANSACTION_SETTLEMENT
  allowPartialCapture?: boolean; // TRANSACTION_PAYMENT
  statusMapping?: Record<string, string>; // EXTERNAL_VALIDATION : interne -> externe attendu
  validation?: {
    maxAmount?: number; // VALIDATION_EXPORT : montant max auto-validable
    requireNoAnomaly: boolean;
    riskScoreThreshold: number; // au-delà → revue humaine obligatoire
    exportFormat: 'CSV' | 'EXCEL' | 'PDF';
  };
}

const COMMON: MatchingRules = {
  matchingKeys: { left: [], right: [] },
  assist: true,
  matchKeyFields: ['externalRef'],
  stripPrefixes: [],
  caseInsensitive: true,
  amountTolerance: { mode: 'EXACT', value: 0 },
  considerFees: true,
  dateWindow: { days: 2, businessDays: true },
  cardinality: 'ONE_TO_ONE',
  uniqueMatch: true,
};

/** Règles proposées par défaut à la création, selon le type de campagne. */
export function defaultRulesFor(type: CampaignType): MatchingRules {
  switch (type) {
    case CampaignType.TRANSACTION_SETTLEMENT:
      return {
        ...COMMON,
        stripPrefixes: ['STL-'],
        detectDuplicates: true,
      };
    case CampaignType.TRANSACTION_PAYMENT:
      return {
        ...COMMON,
        matchKeyFields: ['externalRef'],
        allowPartialCapture: true,
      };
    case CampaignType.EXTERNAL_VALIDATION:
      return {
        ...COMMON,
        amountTolerance: { mode: 'EXACT', value: 0 },
        statusMapping: { CAPTURED: 'SETTLED', AUTHORIZED: 'CAPTURED' },
      };
    case CampaignType.VALIDATION_EXPORT:
      return {
        ...COMMON,
        cardinality: 'ONE_TO_ONE',
        validation: {
          maxAmount: 1_000_000,
          requireNoAnomaly: true,
          riskScoreThreshold: 0.7,
          exportFormat: 'EXCEL',
        },
      };
    default:
      return COMMON;
  }
}
