/**
 * Fuseau fixé pour le formatage.
 *
 * Sans cela, un Server Component formate avec le fuseau du conteneur (UTC)
 * et le navigateur re-formate avec celui de l'utilisateur : les deux chaînes
 * diffèrent et React signale un décalage d'hydratation (#418). Le domaine
 * étant l'UEMOA, Ouagadougou est la référence métier.
 */
const FIXED_LOCALE = { timeZone: 'Africa/Ouagadougou' } as const;

/** Formate un montant FCFA (string BigInt) avec séparateurs de milliers. */
export function formatFcfa(amount: string | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return '—';
  const n = Number(amount);
  if (Number.isNaN(n)) return amount;
  return `${n.toLocaleString('fr-FR')} FCFA`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', {
    ...FIXED_LOCALE,
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)} %`;
}

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'En attente',
  MATCHED: 'Rapproché',
  DISCREPANCY: 'Écart',
};

export const statusLabel = (s: string): string => STATUS_LABELS[s] ?? s;

const DISCREPANCY_LABELS: Record<string, string> = {
  TIMING: 'Délai',
  FEES: 'Frais',
  MISSING_INTERNAL: 'Manquant (interne)',
  MISSING_PARTNER: 'Manquant (partenaire)',
  DUPLICATE: 'Doublon',
  FORMAT: 'Format',
  OTHER: 'Autre',
};

export const discrepancyLabel = (t: string | null): string =>
  t ? DISCREPANCY_LABELS[t] ?? t : '—';
