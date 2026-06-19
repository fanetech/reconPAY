import { Controller, Get } from '@nestjs/common';
import { HealthService } from './health.service';
import {
  AggregatedHealthResponse,
  HealthResponse,
} from './health.types';
import { Public } from '../../common/decorators/public.decorator';

@Controller()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /** Liveness probe used by docker-compose healthcheck. */
  @Public()
  @Get('health')
  getHealth(): HealthResponse {
    return this.healthService.getOwnHealth();
  }

  /** Backend status + downstream AI service status (consommé par le front). */
  @Public()
  @Get('health/aggregate')
  getAggregate(): Promise<AggregatedHealthResponse> {
    return this.healthService.getAggregatedHealth();
  }
}
