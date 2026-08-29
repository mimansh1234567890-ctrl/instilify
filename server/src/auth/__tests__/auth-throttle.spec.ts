import { AuthController } from '../auth.controller';

/**
 * Login is not in this list on purpose. `auth.service.ts` caps attempts per
 * account — ten failures inside fifteen minutes locks it for fifteen — and an
 * address-wide limit in front of that answers first and hides it. Twelve wrong
 * passwords in a row all returning 401 is that lockout working, not the absence
 * of one: it must not announce itself.
 *
 * These two have nothing else capping them. One mails a code to an address the
 * caller names; the other guesses a six-digit number.
 *
 * This asserts the metadata Nest actually reads, not that a decorator appears
 * in the source — a comment or a string in the wrong place would satisfy that
 * and change nothing at runtime.
 */
describe('the entry points nothing else caps are rate limited', () => {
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

  it.each(['forgotPassword', 'verifyOtp'] as Array<keyof AuthController>)(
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
