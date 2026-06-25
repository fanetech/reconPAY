// Types & libellés partagés pour les campagnes (front).

export type CampaignType =
  | 'TRANSACTION_SETTLEMENT'
  | 'TRANSACTION_PAYMENT'
  | 'EXTERNAL_VALIDATION'
  | 'VALIDATION_EXPORT';

export type CampaignStatus =
  | 'DRAFT'
  | 'IMPORTING'
  | 'READY'
  | 'RUNNING'
  | 'REVIEW'
  | 'CLOSED';

export const CAMPAIGN_TYPE_LABEL: Record<CampaignType, string> = {
  TRANSACTION_SETTLEMENT: 'Transaction ↔ Règlement',
  TRANSACTION_PAYMENT: 'Transaction ↔ Paiement',
  EXTERNAL_VALIDATION: 'Validation externe',
  VALIDATION_EXPORT: 'Validation & export',
};

export const CAMPAIGN_TYPE_DESC: Record<CampaignType, string> = {
  TRANSACTION_SETTLEMENT:
    'Rapprocher les transactions internes avec les règlements partenaires.',
  TRANSACTION_PAYMENT:
    'Rapprocher les transactions avec les paiements reçus.',
  EXTERNAL_VALIDATION:
    'Corriger les transactions et valider depuis un système externe.',
  VALIDATION_EXPORT:
    'Valider une liste de transactions puis l’exporter.',
};

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  DRAFT: 'Brouillon',
  IMPORTING: 'Import en cours',
  READY: 'Prête',
  RUNNING: 'En cours',
  REVIEW: 'En revue',
  CLOSED: 'Clôturée',
};

export interface Campaign {
  id: string;
  name: string;
  type: CampaignType;
  category: string | null;
  status: CampaignStatus;
  periodStart: string | null;
  periodEnd: string | null;
  rules: Record<string, unknown>;
  createdAt: string;
  _count?: { sources: number; entries: number; discrepancies: number };
}
