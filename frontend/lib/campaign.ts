// Types & libellés partagés pour les campagnes (front).

export type CampaignType =
  | 'TRANSACTION_SETTLEMENT'
  | 'TRANSACTION_PAYMENT';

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
};

export const CAMPAIGN_TYPE_DESC: Record<CampaignType, string> = {
  TRANSACTION_SETTLEMENT:
    'Rapprocher les transactions internes avec les règlements partenaires.',
  TRANSACTION_PAYMENT:
    'Rapprocher les transactions avec les paiements reçus.',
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
