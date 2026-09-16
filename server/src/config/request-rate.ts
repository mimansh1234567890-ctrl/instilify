/**
 * Requests a minute, per caller.
 *
 * 120 everywhere except a test environment, and unreachable from outside one.
 *
 * The counter lives in Redis now (`RedisThrottlerStorage`), so it no longer
 * resets each time a Nest application is constructed. The end-to-end suite
 * boots fifty-one applications and drives six hundred requests from a single
 * address, which is nothing like a real caller and would spend the whole run
 * refusing itself.
 *
 * Same shape as `BCRYPT_COST` in `auth.service`, and for the same reason: a
 * test environment may be lenient, nothing else may, and the escape is refused
 * here rather than left to a deployment checklist. Unlike that one this does
 * not throw on a bad value — a rate limit is not a credential, and falling back
 * to the safe number is better than refusing to start.
 *
 * Its own file rather than a function in `app.module`, so it can be tested
 * without importing the whole application graph.
 */
export function requestsPerMinute(): number {
  if (process.env.NODE_ENV !== 'test') return 120;
  const raw = Number(process.env.THROTTLE_LIMIT);
  return Number.isInteger(raw) && raw > 0 ? raw : 120;
}
