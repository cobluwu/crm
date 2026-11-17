import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { Pool } from 'pg';
import Redis from 'ioredis';
import { getEnv } from '../config/env';
import type { HealthResponse } from '@crm/shared';

@Injectable()
export class HealthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HealthService.name);
  private pool!: Pool;
  private redis!: Redis;

  onModuleInit(): void {
    const env = getEnv();

    this.pool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 2,
      connectionTimeoutMillis: 3_000,
      idleTimeoutMillis: 30_000,
    });

    this.redis = new Redis(env.REDIS_URL, {
      connectTimeout: 3_000,
      commandTimeout: 3_000,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.pool?.end();
    } catch {
      // Ignore cleanup error on shutdown
    }
    try {
      this.redis?.disconnect();
    } catch {
      // Ignore cleanup error on shutdown
    }
  }

  async check(): Promise<HealthResponse> {
    const [db, cache] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
    ]);

    return {
      status: db && cache ? 'ok' : 'degraded',
      database: db ? 'connected' : 'disconnected',
      redis: cache ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    };
  }

  private async checkDatabase(): Promise<boolean> {
    try {
      const client = await this.pool.connect();
      try {
        await client.query('SELECT 1');
        return true;
      } finally {
        client.release();
      }
    } catch (err) {
      this.logger.warn('Database health check failed: ' + (err instanceof Error ? err.message : String(err)));
      return false;
    }
  }

  private async checkRedis(): Promise<boolean> {
    try {
      if (this.redis.status === 'wait' || this.redis.status === 'close') {
        await this.redis.connect();
      }
      const result = await this.redis.ping();
      return result === 'PONG';
    } catch (err) {
      this.logger.warn('Redis health check failed: ' + (err instanceof Error ? err.message : String(err)));
      return false;
    }
  }
}
