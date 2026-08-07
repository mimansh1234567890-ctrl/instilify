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
export type Source = 'loading' | 'server' | 'offline';

export function useServerData<T>(
  fetcher: () => Promise<T>,
  fallback: T
): { data: T; source: Source; reload: () => void } {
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
      } catch {
        if (cancelled) return;
        // Offline is an expected state here, not an error worth surfacing.
        setData(fallback);
        setSource('offline');
      }
    })();

    return () => {
      cancelled = true;
    };
    // `fetcher` is recreated each render by most callers; `nonce` is the
    // explicit reload signal instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  return { data, source, reload };
}
