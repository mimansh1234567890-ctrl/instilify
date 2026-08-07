import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Platform-safe key/value store.
 *
 * expo-secure-store has no web implementation, and the app ships a web target
 * (`expo start --web`, `output: "static"`), so calling it directly there throws.
 * Web falls back to localStorage, guarded for static rendering where `window`
 * does not exist.
 */
const isWeb = Platform.OS === 'web';

export async function getItem(key: string): Promise<string | null> {
  try {
    if (isWeb) {
      if (typeof window === 'undefined') return null;
      return window.localStorage.getItem(key);
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  try {
    if (isWeb) {
      if (typeof window === 'undefined') return;
      window.localStorage.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    // Storage is best-effort: a failed write should never crash the app.
  }
}

export async function removeItem(key: string): Promise<void> {
  try {
    if (isWeb) {
      if (typeof window === 'undefined') return;
      window.localStorage.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Ignore — see setItem.
  }
}
