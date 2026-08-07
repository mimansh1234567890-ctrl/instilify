import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
  constructor(config: ConfigService) {
    const url = config.get<string>('REDIS_URL', 'redis://localhost:6379');
    super(url as string);
    this.on('connect', () => console.log('✅ Redis connected'));
    this.on('error', (err: Error) => console.error('❌ Redis error:', err.message));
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
