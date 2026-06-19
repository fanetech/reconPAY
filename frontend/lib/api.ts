/**
 * Client API côté serveur (Server Components).
 * Utilise BACKEND_INTERNAL_URL (réseau Docker) côté serveur ;
 * le navigateur ne parle jamais directement au service IA (cf. CLAUDE.md §3).
 */

export type ServiceStatus = 'ok' | 'degraded' | 'down';

export interface HealthResponse {
  service: string;
  status: ServiceStatus;
  timestamp: string;
}

export interface DependencyError {
  service: string;
  status: ServiceStatus;
  error: string;
}

export interface AggregatedHealthResponse extends HealthResponse {
  dependencies: {
    aiService: HealthResponse | DependencyError;
  };
}

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

/**
 * Récupère le statut agrégé du backend (+ ping service IA).
 * Renvoie null si le backend est injoignable.
 */
export async function fetchAggregatedHealth(): Promise<AggregatedHealthResponse | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/health/aggregate`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as AggregatedHealthResponse;
  } catch {
    return null;
  }
}

// ─────────────────────────── Réconciliation (J2) ───────────────────────────

export type ReconStatus = 'PENDING' | 'MATCHED' | 'DISCREPANCY';

export interface ReconciliationSession {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  totalProcessed: number;
  matchedCount: number;
  discrepancyCount: number;
  autoMatchRate: number;
  triggeredBy: string | null;
}

export interface ReconStats {
  pending: number;
  matched: number;
  discrepancy: number;
  openDiscrepancies: number;
}

export interface TransactionRow {
  id: string;
  externalRef: string;
  amount: string; // BigInt sérialisé en string
  currency: string;
  reconciliationStatus: ReconStatus;
  transactionDate: string;
  channel: { code: string; name: string } | null;
  partner: { code: string; name: string } | null;
  merchant: { externalId: string; name: string } | null;
}

export interface TransactionPage {
  total: number;
  items: TransactionRow[];
  limit: number;
  offset: number;
}

export interface DiscrepancyRow {
  id: string;
  type: string;
  status: string;
  suggestedType: string | null;
  amountGap: string | null;
  comment: string | null;
  createdAt: string;
  transaction: { externalRef: string; amount: string } | null;
  settlement: { partnerRef: string; amount: string } | null;
}

export interface ReferenceData {
  channels: Array<{ id: string; code: string; name: string }>;
  partners: Array<{ id: string; code: string; name: string }>;
  merchants: Array<{ id: string; externalId: string; name: string }>;
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    // Server Component : transmet le cookie HttpOnly au backend (endpoints
    // protégés par le guard JWT global). `cookies()` n'est lisible que côté serveur.
    const { cookies } = await import('next/headers');
    const cookieHeader = cookies().toString();
    const res = await fetch(`${BACKEND_URL}/api${path}`, {
      cache: 'no-store',
      headers: cookieHeader ? { cookie: cookieHeader } : {},
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const fetchReconStats = () =>
  getJson<ReconStats>('/reconciliation/stats');

export const fetchSessions = () =>
  getJson<ReconciliationSession[]>('/reconciliation/sessions');

export const fetchReferenceData = () =>
  getJson<ReferenceData>('/reconciliation/reference-data');

export const fetchDiscrepancies = () =>
  getJson<DiscrepancyRow[]>('/reconciliation/discrepancies');

export async function fetchTransactions(
  params: Record<string, string>,
): Promise<TransactionPage | null> {
  const qs = new URLSearchParams(params).toString();
  return getJson<TransactionPage>(`/reconciliation/transactions?${qs}`);
}
