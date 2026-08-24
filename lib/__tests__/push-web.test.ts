/**
 * The web build must not evaluate the native notifications module.
 *
 * `push.ts` imports `expo-notifications` at the top level and `_layout.tsx`
 * imports `push.ts`, so rendering the root layout — which Expo Router does on
 * the server for web — ran that module's initialisation against a Node
 * environment with no `localStorage`. It logged a TypeError twice on every page
 * load, before a single component rendered.
 *
 * The failure is at module *evaluation*, so a `Platform.OS` check inside a
 * function cannot prevent it. Metro resolving `push.web.ts` ahead of `push.ts`
 * is what stops the import happening at all.
 *
 * ── Why this asserts behaviour rather than reading the file ────────────
 *
 * The first version read both modules off disk and grepped them. That needs
 * `fs` and `__dirname`, which the root tsconfig has no types for — jest
 * transpiled it happily and `tsc` failed, which is a mistake I had already made
 * and committed a fix for earlier in this same session.
 *
 * Mocking the module so any access throws is a better check anyway: it fails if
 * the import comes back by any route, including one a grep would not spot.
 */

jest.mock('expo-notifications', () => {
  throw new Error('expo-notifications must not be evaluated on web');
});

jest.mock('expo-device', () => {
  throw new Error('expo-device must not be evaluated on web');
});

import * as webPush from '../push.web';

describe('push on web', () => {
  it('loads without touching the native notification modules', () => {
    // Importing this file above is the assertion: either mock throws if
    // push.web reaches for them, directly or transitively.
    expect(typeof webPush.registerForPush).toBe('function');
    expect(typeof webPush.configureForegroundBehaviour).toBe('function');
  });

  it('reports honestly that it did not register', async () => {
    const result = await webPush.registerForPush();

    // Never ok:true. A browser tab has no push token, and claiming otherwise is
    // how somebody ends up expecting to be told about a deal and hearing
    // nothing.
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/app/i);
      expect(result.fixable).toBe('unknown');
    }
  });

  it('configures nothing without throwing', () => {
    expect(() => webPush.configureForegroundBehaviour()).not.toThrow();
  });
});
