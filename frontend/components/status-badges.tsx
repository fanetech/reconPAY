import { Badge } from '@/components/ui/badge';

type Variant = 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'muted';

// Statut de réconciliation des transactions.
const RECON: Record<string, { label: string; variant: Variant }> = {
  MATCHED: { label: 'Rapproché', variant: 'success' },
  PENDING: { label: 'En attente', variant: 'muted' },
  DISCREPANCY: { label: 'Écart', variant: 'destructive' },
};

export function ReconBadge({ status }: { status: string }) {
  const s = RECON[status] ?? { label: status, variant: 'secondary' as Variant };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

// Type d'écart.
const DISC_TYPE: Record<string, string> = {
  TIMING: 'Délai',
  FEES: 'Frais',
  MISSING_INTERNAL: 'Manquant (interne)',
  MISSING_PARTNER: 'Manquant (partenaire)',
  DUPLICATE: 'Doublon',
  FORMAT: 'Format',
  OTHER: 'Autre',
};

export function DiscrepancyTypeBadge({ type }: { type: string | null }) {
  return <Badge variant="warning">{type ? DISC_TYPE[type] ?? type : '—'}</Badge>;
}

// Statut d'un écart.
const DISC_STATUS: Record<string, { label: string; variant: Variant }> = {
  OPEN: { label: 'Ouvert', variant: 'secondary' },
  IN_PROGRESS: { label: 'En cours', variant: 'default' },
  RESOLVED: { label: 'Résolu', variant: 'success' },
  TO_ADJUST: { label: 'À valider', variant: 'warning' },
  DISCARDED: { label: 'Écarté', variant: 'muted' },
  ESCALATED: { label: 'Escaladé', variant: 'destructive' },
};

export function DiscrepancyStatusBadge({ status }: { status: string }) {
  const s = DISC_STATUS[status] ?? { label: status, variant: 'secondary' as Variant };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

// Criticité d'une alerte.
const SEVERITY: Record<string, { label: string; variant: Variant }> = {
  CRITICAL: { label: 'Critique', variant: 'destructive' },
  WARNING: { label: 'Avertissement', variant: 'warning' },
  INFO: { label: 'Info', variant: 'muted' },
};

export function SeverityBadge({ severity }: { severity: string }) {
  const s = SEVERITY[severity] ?? { label: severity, variant: 'secondary' as Variant };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

// Statut d'une alerte.
const ALERT_STATUS: Record<string, { label: string; variant: Variant }> = {
  OPEN: { label: 'Ouverte', variant: 'secondary' },
  CONFIRMED: { label: 'Confirmée', variant: 'destructive' },
  FALSE_POSITIVE: { label: 'Faux positif', variant: 'muted' },
  WATCHING: { label: 'Surveillance', variant: 'warning' },
};

export function AlertStatusBadge({ status }: { status: string }) {
  const s = ALERT_STATUS[status] ?? { label: status, variant: 'secondary' as Variant };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}
