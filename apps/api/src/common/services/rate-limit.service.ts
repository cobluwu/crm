import { Injectable, OnModuleDestroy, HttpStatus, HttpException } from '@nestjs/common';
import Redis from 'ioredis';
import { getEnv } from '../../config/env';

export interface RateLimitOptions {
  key: string;
  limit: number;
  windowSeconds: number;
  message?: string;
}

@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly redis: Redis;
  private prefix = 'crm:rl:';

  constructor() {
    const env = getEnv();
    this.redis = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 3,
      lazyConnect: false,
    });
  }

  setPrefix(prefix: string): void {
    this.prefix = prefix;
  }

  async checkRateLimit(options: RateLimitOptions): Promise<void> {
    const fullKey = `${this.prefix}${options.key}`;
    const current = await this.redis.incr(fullKey);

    if (current === 1) {
      await this.redis.expire(fullKey, options.windowSeconds);
    }

    if (current > options.limit) {
      const ttl = await this.redis.ttl(fullKey);
      throw new HttpException(
        {
          message: options.message || 'Too many requests, please try again later',
          details: { retryAfterSeconds: ttl > 0 ? ttl : options.windowSeconds },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async resetKeysWithPrefix(pattern = '*'): Promise<void> {
    const keys = await this.redis.keys(`${this.prefix}${pattern}`);
    if (keys.length > 0) {
      await this.redis.del(...keys);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit();
  }
}
