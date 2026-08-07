import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { getItem, removeItem, setItem } from './storage';

/**
 * `useState` that reads its initial value back from device storage and writes
 * every change to it.
 *
 * Writes are gated on *which* key has finished hydrating rather than a plain
 * boolean. Two things depend on that:
 *
 *  - on first mount, the seed value must not overwrite stored data before the
 *    read resolves;
 *  - when `key` changes (keys are scoped per signed-in user), the previous
 *    user's in-memory value must not be written under the new user's key.
 *
 * Keep stored values small — the native backing store is the keychain, which is
 * meant for modest payloads, not bulk data.
 */
export function usePersistedState<T>(
  key: string,
  initial: T
): [T, Dispatch<SetStateAction<T>>, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);

  // The seed is only consulted on (re)hydration, so a caller passing a fresh
  // array literal every render must not retrigger the load.
  const initialRef = useRef(initial);
  initialRef.current = initial;

  const loadingKey = useRef<string | null>(null);

  useEffect(() => {
    if (loadingKey.current === key) return;
    loadingKey.current = key;

    let cancelled = false;

    // Drop the previous key's data immediately so nothing from the last
    // session is visible while the new key loads.
    setValue(initialRef.current);

    (async () => {
      const raw = await getItem(key);
      if (cancelled) return;

      if (raw) {
        try {
          setValue(JSON.parse(raw) as T);
        } catch {
          // Corrupt or schema-changed payload — drop it and fall back to the seed.
          await removeItem(key);
        }
      }
      setHydratedKey(key);
    })();

    return () => {
      cancelled = true;
    };
  }, [key]);

  useEffect(() => {
    if (hydratedKey !== key) return;
    setItem(key, JSON.stringify(value));
  }, [key, value, hydratedKey]);

  return [value, setValue, hydratedKey === key];
}

/** Namespaces a storage key to the signed-in account. */
export function scopedKey(base: string, accountId: string | undefined): string {
  // SecureStore keys allow alphanumerics, ".", "-" and "_" only.
  const account = (accountId ?? 'guest').replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${base}.${account}`;
}
