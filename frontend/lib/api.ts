/**
 * Client API côté serveur (Server Components).
 * Utilise BACKEND_INTERNAL_URL (réseau Docker) côté serveur ;
 * le navigateur ne parle au backend que via les routes proxy (cf. CLAUDE.md §3).
 */

export type ServiceStatus = 'ok' | 'degraded' | 'down';

export interface HealthResponse {
  service: string;
  status: ServiceStatus;
  timestamp: string;
}

export interface DependencyStatus {
  service: string;
  status: ServiceStatus;
  error?: string;
}

export interface AggregatedHealthResponse extends HealthResponse {
  dependencies: {
    database: DependencyStatus;
    redis: DependencyStatus;
  };
}

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

/**
 * Récupère le statut agrégé du backend (+ base de données, Redis).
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
