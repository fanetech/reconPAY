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
