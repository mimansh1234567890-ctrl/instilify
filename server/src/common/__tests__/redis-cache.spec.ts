import { RedisService } from '../redis.service';

/**
 * A cache that cannot be reached is a miss. A security counter that cannot be
 * reached is a denial. This file pins both halves of that, because they live
 * on the same object and the difference is the whole point.
 *
 * `getCache`/`setCache` swallow a Redis failure so an endpoint that can
 * compute its answer without a cache still answers — ai-insights and discover
 * both read the cache before their try block, so an unreachable Redis turned a
 * working fallback path into a 500.
 *
 * The raw commands must not swallow anything. The login lockout counter, the
 * single-use step-up token and the pending 2FA ticket all deny when Redis does
 * not answer. Making the client fail soft everywhere would turn each of those
 * into a bypass, which is why the two behaviours are asserted together.
 */
describe('the cache layer when Redis is unreachable', () => {
  /** A RedisService with its inherited commands replaced by failures. */
  const withFailingRedis = () => {
    const svc = Object.create(RedisService.prototype) as RedisService;
    const boom = () => Promise.reject(new Error('Connection is closed.'));
    Object.assign(svc, { get: boom, set: boom, incr: boom, del: boom, getdel: boom });
    return svc;
  };

  it('reads as a miss rather than throwing', async () => {
    await expect(withFailingRedis().getCache('any-key')).resolves.toBeNull();
  });

  it('writes without throwing, so the caller still returns its answer', async () => {
    await expect(withFailingRedis().setCache('any-key', { a: 1 })).resolves.toBeUndefined();
  });

  it('still rejects on the raw commands the security paths use', async () => {
    const svc = withFailingRedis();
    // Each of these backs a control that must deny when it cannot check:
    // get -> the login lockout, getdel -> the single-use step-up token,
    // incr -> the failed-attempt counter, del -> consuming a 2FA ticket.
    await expect(svc.get('login:lock:someone')).rejects.toThrow();
    await expect(svc.getdel('stepup:token')).rejects.toThrow();
    await expect(svc.incr('login:fail:someone')).rejects.toThrow();
    await expect(svc.del('pending:ticket')).rejects.toThrow();
  });

  it('still parses a real cached value, and treats corrupt JSON as a miss', async () => {
    const svc = Object.create(RedisService.prototype) as RedisService;
    Object.assign(svc, { get: (k: string) => Promise.resolve(k === 'good' ? '{"v":42}' : 'not json') });
    await expect(svc.getCache<{ v: number }>('good')).resolves.toEqual({ v: 42 });
    await expect(svc.getCache('bad')).resolves.toBeNull();
  });
});
