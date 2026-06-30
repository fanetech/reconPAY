import { CampaignType } from '@prisma/client';

/**
 * Règles de réconciliation paramétrables, portées par la campagne
 * (cf. docs/CONCEPTION-CAMPAGNES.md §3ter). Modifiables à tout moment et lues
 * par l'IA pour cadrer ses suggestions.
 */
export interface MatchingRules {
  // ---- Stratégies de rapprochement (activables indépendamment) ----
  strategies: {
    normalization: boolean; // rapprochement déterministe par clé normalisée
    aiSuggestion: boolean; // proposition d'appariements flous par l'IA
    manual: boolean; // appariement manuel (clés définies par côté)
  };
  // Clés d'appariement manuel par côté (mode manuel).
  manualKeys: {
    left: string[];
    right: string[];
  };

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
  strategies: { normalization: true, aiSuggestion: true, manual: true },
  manualKeys: { left: ['externalRef'], right: ['externalRef'] },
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
