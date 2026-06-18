/**
 * Shared types between backend (NestJS) and frontend (Next.js).
 * Kept framework-agnostic and free of runtime dependencies.
 */

/** Health status reported by an individual service. */
export type ServiceStatus = 'ok' | 'degraded' | 'down';

/** Standard health-check payload returned by every service `/health` route. */
export interface HealthResponse {
  service: string;
  status: ServiceStatus;
  timestamp: string;
}

/**
 * Aggregated health returned by the backend: its own status plus the status
 * of the downstream AI service it pings (J0 success criterion).
 */
export interface AggregatedHealthResponse extends HealthResponse {
  dependencies: {
    aiService: HealthResponse | { service: string; status: ServiceStatus; error: string };
  };
}
