import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

const REQUEST_LIST_PREFIX = 'requests:list:';

@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private client: Redis | null = null;
  private ttlSeconds = 15;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    this.ttlSeconds = Number(
      this.configService.get<string>('CACHE_TTL_SECONDS') ?? 15,
    );

    if (!redisUrl) {
      this.logger.warn('REDIS_URL is not set; request-list caching is disabled');
      return;
    }

    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    try {
      await this.client.connect();
      this.logger.log('Connected to Redis');
    } catch (error) {
      this.logger.warn(
        `Redis unavailable, continuing without cache: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      this.client.disconnect();
      this.client = null;
    }
  }

  async onModuleDestroy() {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
      this.client = null;
    }
  }

  isReady() {
    return this.client?.status === 'ready';
  }

  async getJson<T>(key: string): Promise<T | null> {
    if (!this.client) {
      return null;
    }

    try {
      const raw = await this.client.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch (error) {
      this.logger.warn(
        `Cache read failed for ${key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds = this.ttlSeconds) {
    if (!this.client) {
      return;
    }

    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.logger.warn(
        `Cache write failed for ${key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  requestListKey(userId: string) {
    return `${REQUEST_LIST_PREFIX}${userId}`;
  }

  async invalidateRequestLists() {
    if (!this.client) {
      return;
    }

    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.client.scan(
          cursor,
          'MATCH',
          `${REQUEST_LIST_PREFIX}*`,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.client.del(...keys);
        }
      } while (cursor !== '0');
    } catch (error) {
      this.logger.warn(
        `Cache invalidation failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
