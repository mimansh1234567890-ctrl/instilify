import { Injectable, Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';

import { RedisService } from './redis.service';

/**
 * Request counting that survives more than one replica.
 *
 * `ThrottlerModule.forRoot` with no storage keeps its counters in a `Map` in
 * the process. Everything else here is built for horizontal scale — LAUNCH.md
 * says so in as many words, the scheduler claims work with `FOR UPDATE SKIP
 * LOCKED` precisely so extra replicas are safe, and auth state was put in a
 * managed Redis for the same reason. The rate limiter was the one control that
 * quietly was not: with N replicas behind a load balancer the documented
 * "120/min" is N × 120, the 10/min on password reset is N × 10, and every
 * counter resets on every deploy.
 *
 * ── Why Lua ──
 *
 * Read-then-write across separate commands races: two replicas can both read 9
 * against a limit of 10 and both allow. The whole point of moving the counter
 * out of the process is lost if the increment is not atomic, so the decision is
 * made inside Redis in one step.
 *
 * ── Why this fails open ──
 *
 * If Redis cannot be reached, requests are allowed rather than refused. A rate
 * limiter that denies on its own outage turns a cache blip into a total outage,
 * which is a worse failure than the one it is guarding against.
 *
 * That would be the wrong call if it opened a hole, and here it does not.
 * `RedisService` deliberately leaves the raw commands failing closed, so during
 * a Redis outage the login lockout counter, the step-up token and the pending
 * 2FA ticket all deny — the brute-force path this limiter protects is already
 * shut by the controls next to it. Failing open costs nothing that is not
 * already closed.
 */

/** Matches the in-memory service: milliseconds in, whole seconds out. */
const toSeconds = (ms: number) => Math.ceil(ms / 1000);

/**
 * KEYS: the hit counter, and the block marker.
 * ARGV: ttl (ms), limit, block duration (ms).
 * Returns: hits, ms until the window expires, blocked, ms until the block ends.
 *
 * While a key is blocked nothing is counted and the block's remaining time is
 * returned — the same shape the in-memory storage produces. Setting the block
 * also shortens the counter to the block's life, so the two expire together and
 * the request after a block starts a fresh window at one, rather than arriving
 * to a counter still sitting above the limit.
 */
const SCRIPT = `
local blockTtl = redis.call('PTTL', KEYS[2])
if blockTtl > 0 then
  local held = tonumber(redis.call('GET', KEYS[1]) or '0')
  return { held, redis.call('PTTL', KEYS[1]), 1, blockTtl }
end

local hits = redis.call('INCR', KEYS[1])
if hits == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end

local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end

if hits > tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], 1, 'PX', ARGV[3])
  redis.call('PEXPIRE', KEYS[1], ARGV[3])
  return { hits, ttl, 1, tonumber(ARGV[3]) }
end

return { hits, ttl, 0, 0 }
`;

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly log = new Logger(RedisThrottlerStorage.name);
  /** So an unreachable Redis does not write a line per request. */
  private lastComplaintAt = 0;

  constructor(private readonly redis: RedisService) {
    // ioredis sends EVALSHA and falls back to EVAL on a cache miss, so the
    // script body does not cross the wire on every request.
    this.redis.defineCommand('throttlerIncrement', { numberOfKeys: 2, lua: SCRIPT });
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    // Named, because two throttlers on one route count separately — a route
    // with its own @Throttle must not share a counter with the global one.
    const hitsKey = `throttle:${throttlerName}:${key}`;
    const blockKey = `throttle:${throttlerName}:${key}:blocked`;

    try {
      const [hits, msToExpire, blocked, msToBlockExpire] = (await (this.redis as any).throttlerIncrement(
        hitsKey,
        blockKey,
        ttl,
        limit,
        blockDuration,
      )) as [number, number, number, number];

      return {
        totalHits: hits,
        timeToExpire: toSeconds(Math.max(msToExpire, 0)),
        isBlocked: blocked === 1,
        timeToBlockExpire: toSeconds(Math.max(msToBlockExpire, 0)),
      };
    } catch (err) {
      this.complain(err);
      // Open. See the note on this class for why that is safe here.
      return { totalHits: 0, timeToExpire: toSeconds(ttl), isBlocked: false, timeToBlockExpire: 0 };
    }
  }

  private complain(err: unknown) {
    const now = Date.now();
    if (now - this.lastComplaintAt < 30_000) return;
    this.lastComplaintAt = now;
    this.log.warn(
      `Rate limiting is not counting — Redis did not answer: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
