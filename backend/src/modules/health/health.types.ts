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
