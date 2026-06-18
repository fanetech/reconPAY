import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import {
  AggregatedHealthResponse,
  HealthResponse,
} from './health.types';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly http: HttpService,
  ) {}

  /** Backend self health. */
  getOwnHealth(): HealthResponse {
    return {
      service: 'backend',
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Backend health + downstream ping to the AI service (J0 success criterion).
   * Never throws: a failing dependency is reported as `down`.
   */
  async getAggregatedHealth(): Promise<AggregatedHealthResponse> {
    const own = this.getOwnHealth();
    const aiServiceUrl = this.config.get<string>('aiServiceUrl');

    try {
      const { data } = await firstValueFrom(
        this.http.get<HealthResponse>(`${aiServiceUrl}/health`, {
          timeout: 3000,
        }),
      );

      return {
        ...own,
        status: data.status === 'ok' ? 'ok' : 'degraded',
        dependencies: { aiService: data },
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`Ping service IA échoué: ${message}`);

      return {
        ...own,
        status: 'degraded',
        dependencies: {
          aiService: {
            service: 'ai-service',
            status: 'down',
            error: message,
          },
        },
      };
    }
  }
}
