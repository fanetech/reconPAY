import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  AggregatedHealthResponse,
  DependencyStatus,
  HealthResponse,
} from './health.types';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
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
   * Santé du backend + de ses dépendances (base de données, Redis).
   * Never throws: a failing dependency is reported as `down`.
   */
  async getAggregatedHealth(): Promise<AggregatedHealthResponse> {
    const own = this.getOwnHealth();
    const [database, redis] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
    ]);

    // Redis est en dégradation gracieuse : son absence dégrade sans bloquer.
    const status =
      database.status !== 'ok'
        ? 'down'
        : redis.status !== 'ok'
          ? 'degraded'
          : 'ok';

    return { ...own, status, dependencies: { database, redis } };
  }

  private async checkDatabase(): Promise<DependencyStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { service: 'postgres', status: 'ok' };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`Ping base de données échoué: ${message}`);
      return { service: 'postgres', status: 'down', error: message };
    }
  }

  private async checkRedis(): Promise<DependencyStatus> {
    const ok = await this.redis.ping();
    return ok
      ? { service: 'redis', status: 'ok' }
      : { service: 'redis', status: 'down', error: 'ping échoué' };
  }
}
