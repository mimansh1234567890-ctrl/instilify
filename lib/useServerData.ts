import { useCallback, useEffect, useState } from 'react';

/**
 * Loads from the API, falling back to seed data when the server is not
 * running.
 *
 * The app is developed against a backend that is often not up (no hosted
 * environment yet), so a screen that simply fails on fetch would show an error
 * during ordinary UI work. This keeps the demo data visible and reports which
 * source is on screen, so nobody mistakes seed numbers for real ones.
 */
/**
 * Where the value on screen came from.
 *
 * `offline` and `expired` used to be one state, and that difference matters:
 * the creator dashboard rendered its fallback of zero for both, so a creator
 * whose session had lapsed was shown "₹0 held for you" while ₹1,425 was
 * genuinely held for them. Zero is a starting point for an empty account and a
 * false statement for a failed request; a caller can only tell those apart if
 * this does.
 */
export type Source = 'loading' | 'server' | 'offline' | 'expired';

export function useServerData<T>(
  fetcher: () => Promise<T>,
  fallback: T,
  /**
   * Values that change what `fetcher` asks for.
   *
   * Without this the hook fetched once and never again, so a caller that
   * moved its filtering to the server would send one request with the initial
   * filter and then quietly ignore every change — a filter that looks wired
   * and is not. `nonce` remains the explicit manual reload.
   */
  deps: readonly unknown[] = [],
): { data: T; source: Source; loaded: boolean; reload: () => void } {
  const [data, setData] = useState<T>(fallback);
  const [source, setSource] = useState<Source>('loading');
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setSource('loading');
      try {
        const result = await fetcher();
        if (cancelled) return;
        setData(result);
        setSource('server');
      } catch (err) {
        if (cancelled) return;
        // A server that was never reached is an expected state during
        // development. A server that answered 401 is not: the session is gone,
        // and a screen that carries on showing fallback data is telling the
        // user something untrue about their account.
        const authFailed =
          typeof err === 'object' && err !== null && 'isAuthFailure' in err
            ? Boolean((err as { isAuthFailure?: boolean }).isAuthFailure)
            : false;
        setData(fallback);
        setSource(authFailed ? 'expired' : 'offline');
      }
    })();

    return () => {
      cancelled = true;
    };
    // `fetcher` is recreated each render by most callers, so it cannot be a
    // dependency; `nonce` is the manual reload and `deps` is what the caller
    // says actually changes the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, ...deps]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  // `loaded` is the question most callers actually have: may I present this
  // number as fact? Reading `source === 'server'` at every call site invites
  // getting it wrong in one of them.
  return { data, source, loaded: source === 'server', reload };
}
