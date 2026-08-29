import { AuthController } from '../auth.controller';

/**
 * The global throttle is 120 requests a minute. For a password form that is
 * 7,200 guesses an hour from one address, and it was measured: twelve wrong
 * passwords in a row all answered 401 with nothing slowing down. With the
 * limit in place the twenty-first attempt answers 429.
 *
 * This asserts the metadata Nest actually reads, not that a decorator appears
 * in the source — a comment or a string in the wrong place would satisfy that
 * and change nothing at runtime.
 */
describe('authentication entry points are rate limited', () => {
  const THROTTLER_KEYS = ['THROTTLER:TTL', 'THROTTLER:LIMIT', 'throttler:ttl', 'throttler:limit'];

  function throttleMetadata(method: keyof AuthController) {
    const fn = AuthController.prototype[method] as unknown as object;
    const keys = Reflect.getMetadataKeys(fn) as string[];
    const found: Record<string, unknown> = {};
    for (const k of keys) {
      if (String(k).toLowerCase().includes('throttler')) {
        found[String(k)] = Reflect.getMetadata(k, fn);
      }
    }
    return { keys, found };
  }

  it.each(['login', 'forgotPassword', 'verifyOtp'] as Array<keyof AuthController>)(
    '%s carries its own throttle',
    (method) => {
      if (typeof AuthController.prototype[method] !== 'function') {
        throw new Error(`AuthController has no ${String(method)} — the test is out of date, not the code`);
      }
      const { found } = throttleMetadata(method);
      expect(Object.keys(found).length).toBeGreaterThan(0);
      expect(JSON.stringify(found)).toContain('20');
    },
  );

  void THROTTLER_KEYS;
});
