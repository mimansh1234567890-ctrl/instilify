import { RedisThrottlerStorage } from '../redis-throttler.storage';

/**
 * Rate limiting that counts across replicas.
 *
 * `ThrottlerModule.forRoot` with no storage keeps its counters in a `Map` in
 * the process. Everything else in this server is built for horizontal scale, so
 * the documented "120 requests a minute" was really N × 120 across N replicas,
 * the 10/min on password reset was N × 10, and every deploy started everyone
 * from zero again.
 *
 * These tests drive the class against a fake that behaves like Redis rather
 * than a mock that returns a fixed tuple: the script is where the decision is
 * actually made, so a test that does not execute its logic proves nothing.
 */

/**
 * Enough of the ioredis surface to run the script's logic, with a clock the
 * test controls — expiry is most of what this class is about, and waiting a
 * real minute to check a one-minute window is not a test anyone will keep.
 */
function fakeRedis() {
  let now = 0;
  const values = new Map<string, { value: number; expiresAt: number }>();

  const live = (key: string) => {
    const row = values.get(key);
    if (!row) return null;
    if (row.expiresAt <= now) {
      values.delete(key);
      return null;
    }
    return row;
  };
  const pttl = (key: string) => {
    const row = live(key);
    return row ? row.expiresAt - now : -2;
  };

  const redis: any = {
    defineCommand: jest.fn(),
    // The script, in TypeScript. Kept deliberately close to the Lua so the two
    // can be read side by side.
    throttlerIncrement: jest.fn(
      async (hitsKey: string, blockKey: string, ttl: number, limit: number, blockMs: number) => {
        const blockTtl = pttl(blockKey);
        if (blockTtl > 0) {
          return [live(hitsKey)?.value ?? 0, pttl(hitsKey), 1, blockTtl];
        }

        const existing = live(hitsKey);
        const hits = (existing?.value ?? 0) + 1;
        values.set(hitsKey, { value: hits, expiresAt: existing?.expiresAt ?? now + ttl });

        if (hits > limit) {
          values.set(blockKey, { value: 1, expiresAt: now + blockMs });
          values.get(hitsKey)!.expiresAt = now + blockMs;
          return [hits, pttl(hitsKey), 1, blockMs];
        }
        return [hits, pttl(hitsKey), 0, 0];
      },
    ),
  };

  return { redis, advance: (ms: number) => (now += ms) };
}

const MINUTE = 60_000;
const hit = (s: RedisThrottlerStorage, key = 'ip:1.2.3.4') => s.increment(key, MINUTE, 3, MINUTE, 'default');

describe('counting requests', () => {
  it('counts each one, and says how long the window has left', async () => {
    const { redis } = fakeRedis();
    const storage = new RedisThrottlerStorage(redis);

    expect((await hit(storage)).totalHits).toBe(1);
    expect((await hit(storage)).totalHits).toBe(2);

    const third = await hit(storage);
    expect(third.totalHits).toBe(3);
    expect(third.isBlocked).toBe(false);
    // Seconds, not milliseconds — what the in-memory storage returns.
    expect(third.timeToExpire).toBe(60);
  });

  it('BLOCKS ONCE THE LIMIT IS PASSED', async () => {
    const { redis } = fakeRedis();
    const storage = new RedisThrottlerStorage(redis);

    for (let i = 0; i < 3; i++) await hit(storage);
    const over = await hit(storage);

    expect(over.isBlocked).toBe(true);
    expect(over.timeToBlockExpire).toBe(60);
  });

  it('stops counting while blocked, rather than extending the block on every try', async () => {
    const { redis, advance } = fakeRedis();
    const storage = new RedisThrottlerStorage(redis);

    for (let i = 0; i < 4; i++) await hit(storage);
    advance(30_000);

    const during = await hit(storage);
    expect(during.isBlocked).toBe(true);
    // Half the block has elapsed and knocking again did not reset it.
    expect(during.timeToBlockExpire).toBe(30);
  });

  it('starts a fresh window at one after the block ends, not above the limit', async () => {
    const { redis, advance } = fakeRedis();
    const storage = new RedisThrottlerStorage(redis);

    for (let i = 0; i < 4; i++) await hit(storage);
    advance(MINUTE + 1);

    const after = await hit(storage);
    // The counter is shortened to the block's life when the block is set, so
    // both expire together. Otherwise the first request back would meet a
    // counter still sitting at four and be blocked again immediately.
    expect(after.totalHits).toBe(1);
    expect(after.isBlocked).toBe(false);
  });

  it('keeps separate counters per caller', async () => {
    const { redis } = fakeRedis();
    const storage = new RedisThrottlerStorage(redis);

    await hit(storage, 'ip:1.1.1.1');
    await hit(storage, 'ip:1.1.1.1');
    expect((await hit(storage, 'ip:2.2.2.2')).totalHits).toBe(1);
  });

  it('keeps separate counters per throttler, so a tightened route does not share the global one', async () => {
    const { redis } = fakeRedis();
    const storage = new RedisThrottlerStorage(redis);

    await storage.increment('ip:1.2.3.4', MINUTE, 3, MINUTE, 'default');
    const strict = await storage.increment('ip:1.2.3.4', MINUTE, 3, MINUTE, 'login');

    expect(strict.totalHits).toBe(1);
  });
});

describe('when Redis does not answer', () => {
  it('LETS THE REQUEST THROUGH — a limiter that denies on its own outage is a worse outage', async () => {
    const { redis } = fakeRedis();
    redis.throttlerIncrement = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const storage = new RedisThrottlerStorage(redis);

    const result = await hit(storage);

    expect(result.isBlocked).toBe(false);
    // Safe here specifically: RedisService leaves the raw commands failing
    // closed, so during a Redis outage the login lockout, the step-up token and
    // the pending 2FA ticket all deny anyway. Nothing this opens is still shut.
    expect(result.totalHits).toBe(0);
  });

  it('does not write a line per request while it is down', async () => {
    const { redis } = fakeRedis();
    redis.throttlerIncrement = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const storage = new RedisThrottlerStorage(redis);
    const warn = jest.spyOn((storage as any).log, 'warn').mockImplementation(() => undefined);

    for (let i = 0; i < 50; i++) await hit(storage);

    expect(warn).toHaveBeenCalledTimes(1);
  });
});

// ── The limit itself ───────────────────────────────────────────────────────

describe('the configured limit', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
    jest.resetModules();
  });

  const load = () => {
    jest.resetModules();
     
    return require('../../config/request-rate').requestsPerMinute() as number;
  };

  it('is 120 when nothing says otherwise', () => {
    delete process.env.THROTTLE_LIMIT;
    expect(load()).toBe(120);
  });

  it('lets a test environment raise it — the suite is not a caller any limit describes', () => {
    process.env.NODE_ENV = 'test';
    process.env.THROTTLE_LIMIT = '1000000';
    expect(load()).toBe(1_000_000);
  });

  it('IGNORES IT IN PRODUCTION, so a stray env var cannot turn rate limiting off', () => {
    process.env.NODE_ENV = 'production';
    process.env.THROTTLE_LIMIT = '1000000';
    expect(load()).toBe(120);
  });

  it('ignores it in development too — only a test environment is exempt', () => {
    process.env.NODE_ENV = 'development';
    process.env.THROTTLE_LIMIT = '999';
    expect(load()).toBe(120);
  });

  it('falls back to 120 on a value that is not a usable limit', () => {
    process.env.NODE_ENV = 'test';
    for (const junk of ['', 'lots', '0', '-5', '12.5']) {
      process.env.THROTTLE_LIMIT = junk;
      expect(load()).toBe(120);
    }
  });
});
