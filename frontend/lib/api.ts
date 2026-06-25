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
