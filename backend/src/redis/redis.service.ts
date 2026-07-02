import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/**
 * Cache Redis pour les agrégats du tableau de bord (ENF-03 : rafraîchissement
 * ≤ 1 min, dashboard < 3 s). Dégradation gracieuse si Redis est indisponible.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const url = this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    try {
      this.client = new Redis(url, {
        lazyConnect: false,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null, // pas de boucle de reconnexion infinie
      });
      this.client.on('error', (e) =>
        this.logger.warn(`Redis indisponible: ${e.message}`),
      );
    } catch (e) {
      this.logger.warn(`Redis non initialisé: ${e instanceof Error ? e.message : e}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.quit().catch(() => undefined);
  }

  /** Ping santé. Renvoie false si Redis est indisponible. */
  async ping(): Promise<boolean> {
    try {
      return (await this.client?.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  /** Lecture cache JSON. Renvoie null si absent/indisponible. */
  async getJson<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.client?.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  /** Écriture cache JSON avec TTL (secondes). */
  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.client?.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch {
      // dégradation gracieuse : on ignore l'échec de cache
    }
  }
}
