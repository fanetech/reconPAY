/**
 * Représentation normalisée d'une transaction interne, indépendante du format
 * source. Les connecteurs traduisent chaque format partenaire vers ce contrat.
 */
export interface NormalizedTransaction {
  externalRef: string;
  amount: bigint;
  currency: string;
  channelCode: string; // ChannelCode (résolu en id à la persistance)
  merchantExternalId?: string;
  partnerCode?: string;
  status: string;
  transactionDate: Date;
}

/** Représentation normalisée d'un règlement partenaire. */
export interface NormalizedSettlement {
  partnerRef: string;
  amount: bigint;
  netAmount: bigint;
  fees: bigint;
  currency: string;
  partnerCode: string;
  channelCode: string;
  settlementDate: Date;
}

/** Erreur de normalisation rattachée au numéro de ligne source. */
export interface RowError {
  line: number;
  reason: string;
  raw?: Record<string, string>;
}

export interface NormalizationResult<T> {
  valid: T[];
  errors: RowError[];
}

/** Contrat commun à tous les connecteurs. */
export interface Connector<T> {
  readonly format: string;
  normalize(rows: Array<Record<string, string>>): NormalizationResult<T>;
}
