import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

const logger = new Logger('RedisService');

@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
  constructor(config: ConfigService) {
    // 6380, not 6379: the container publishes on 6380 precisely because a
    // host redis-server commonly owns 6379. A 6379 fallback silently
    // connects to that other Redis when REDIS_URL is unset, which is worse
    // than failing — sessions and OTPs land somewhere nobody is looking.
    const url = config.get<string>('REDIS_URL', 'redis://localhost:6380');
    super(url as string);
    this.on('connect', () => logger.log('Redis connected'));
    this.on('error', (err: Error) => logger.error(`Redis error: ${err.message}`));
  }

  async onModuleDestroy() {
    await this.quit();
  }

  /** Cache a value with optional TTL in seconds. */
  async setCache(key: string, value: unknown, ttlSeconds = 300): Promise<void> {
    await this.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }

  /** Get a cached value, or null. */
  async getCache<T = unknown>(key: string): Promise<T | null> {
    const raw = await this.get(key);
    if (!raw) return null;
    try { return JSON.parse(raw) as T; } catch { return null; }
  }
}
