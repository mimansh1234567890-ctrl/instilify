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

  /**
   * The caching pair, and the only two methods here that swallow a failure.
   *
   * A cache that cannot be reached is a miss, not an error. These were plain
   * awaits, so an unreachable Redis rejected — and callers read the cache
   * *before* their try block, which is the natural place to put it. The effect
   * was that endpoints able to compute their answer without any cache at all
   * returned 500 instead: `ai-insights.getInsights` reads the cache on line 61
   * and opens its try on line 68, and discover's AI match does the same. Both
   * already have a full fallback path they never reached.
   *
   * Deliberately scoped to `getCache`/`setCache`. The raw commands — `get`,
   * `set`, `incr`, `del`, `getdel` — are left alone, because the things that
   * use them must fail closed: the login lockout counter, the single-use
   * step-up token and the pending 2FA ticket all deny when Redis does not
   * answer, and that is the correct direction for a security control. Making
   * the whole client fail soft would turn each of those into a bypass.
   */
  async setCache(key: string, value: unknown, ttlSeconds = 300): Promise<void> {
    try {
      await this.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (err) {
      logger.warn(`Could not cache ${key}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Get a cached value, or null — including when the cache is unreachable. */
  async getCache<T = unknown>(key: string): Promise<T | null> {
    let raw: string | null;
    try {
      raw = await this.get(key);
    } catch (err) {
      logger.warn(`Could not read cache ${key}: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
    if (!raw) return null;
    try { return JSON.parse(raw) as T; } catch { return null; }
  }
}
