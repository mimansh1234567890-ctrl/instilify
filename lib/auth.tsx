import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, api } from './api';
import { getItem, setItem, removeItem } from './storage';
import { registerForPush, type PushRegistration } from './push';

/** Signing in either produced a session or still owes a second factor. */
export type SignInResult =
  | { twoFactorRequired: true; pendingToken: string }
  | { twoFactorRequired: false };

/**
 * Every role the server can send, not only the two a person picks at sign-up.
 *
 * This was `'CREATOR' | 'BRAND'`, and `prisma/schema.prisma` has five. So an
 * agency or a staff account arrived typed as something it is not, and any
 * comparison against the other three was a type error rather than a check —
 * which is how the app ended up with no concept of staff at all while thirteen
 * `/ops` endpoints sat behind a guard nothing could reach.
 *
 * `SelectableRole` is the narrower thing sign-up and the profile editor mean:
 * the two sides of the marketplace a person can choose to be. Nobody signs up
 * as an admin.
 */
export type Role = 'CREATOR' | 'BRAND' | 'AGENCY' | 'ADMIN' | 'SUPER_ADMIN';

export type SelectableRole = Extract<Role, 'CREATOR' | 'BRAND'>;

export const DEFAULT_BIO = 'Building something great on Instilify.';

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  handle: string;
  bio: string;
  avatarUrl: string | null;
  verified: boolean;
  /** Required before a brand can fund: the payment provider needs one. */
  phone?: string | null;
  creatorProfile?: {
    niche: string;
    category: string;
    followers: number;
    engagement: number;
    ratePerPost: number;
    platforms: string[];
    location: string;
    trustScore: number;
    /**
     * When the creator last saved their audience figures, or null if never.
     *
     * The only thing on this payload that separates "said zero" from "never
     * said". Without it the profile rendered `?? 0` and showed an untouched
     * account "0 REACH" in the same figure face as a measurement.
     */
    followersUpdatedAt?: string | null;
  } | null;
  brandProfile?: {
    companyName: string;
    industry: string;
    website: string;
  } | null;
};

type AuthState = {
  user: User | null;
  ready: boolean;
  hasOnboarded: boolean;
  hasProfile: boolean;
  loading: boolean;
  /**
   * Whether this device is registered to receive push, and why not if not.
   * Null until registration has been attempted.
   */
  pushState: PushRegistration | null;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  completeTwoFactor: (pendingToken: string, proof: { code?: string; recoveryCode?: string }) => Promise<void>;
  /** Only the two sides of the marketplace: nobody signs up as an agency or as staff. */
  signUp: (name: string, email: string, password: string, role: SelectableRole) => Promise<void>;
  googleAuth: (idToken: string) => Promise<{ twoFactorRequired: boolean; pendingToken?: string; isNew: boolean }>;
  signOut: () => Promise<void>;
  completeOnboarding: () => Promise<void>;
  completeProfileSetup: () => Promise<void>;
  /** Optimistic, then persisted. Throws and rolls back if the write fails. */
  updateUser: (patch: Partial<User>) => Promise<void>;
  refreshUser: () => Promise<void>;
};

const ONBOARDED_KEY = 'instilify.onboarded';
const PROFILE_KEY = 'instilify.profileComplete';
const USER_CACHE_KEY = 'instilify.userCache';

const AuthContext = createContext<AuthState | null>(null);

/**
 * Whether onboarding is genuinely finished, read from the profile itself.
 *
 * Derived rather than stored, which is why a new device gets the right answer
 * as soon as `/users/me` returns — there is no separate "onboarded" flag to
 * fall out of step with the fields it describes. `User.onboarded` exists in the
 * schema and nothing writes it, deliberately: a second answer to this question
 * is the thing worth avoiding, not the thing missing.
 *
 * Brands were permanently incomplete until BrandProfile had something writing
 * to it, so every brand was sent back to setup on every fresh install.
 */
function checkProfileComplete(user: User): boolean {
  if (user.role === 'CREATOR') {
    const p = user.creatorProfile;
    return !!(p && p.niche && p.category && p.platforms?.length > 0);
  }
  if (user.role === 'BRAND') {
    const b = user.brandProfile;
    return !!(b && b.companyName && b.industry);
  }
  return true;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  /** Whether this device is actually registered for push, and why not if not. */
  const [pushState, setPushState] = useState<PushRegistration | null>(null);
  const [hasOnboarded, setHasOnboarded] = useState(false);
  const [hasProfile, setHasProfile] = useState(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);

  // Restore session on mount
  useEffect(() => {
    let cancelled = false;

    (async () => {
      await api.init();
      const [onboarded, profileDone, cachedUser] = await Promise.all([
        getItem(ONBOARDED_KEY),
        getItem(PROFILE_KEY),
        getItem(USER_CACHE_KEY),
      ]);

      if (cancelled) return;
      setHasOnboarded(onboarded === 'true');

      // Try to restore session from cached user while we verify with API
      if (cachedUser) {
        try {
          const cached = JSON.parse(cachedUser) as User;
          setUser(cached);
          /**
           * Derive it; do not let the stored flag outvote the data.
           *
           * `profileDone === 'true' || …` meant a flag written once could keep
           * claiming the profile was complete after the underlying fields had
           * gone — and it was never cleared when the derived answer turned
           * false. The flag is a cache for the moment before the network
           * answers, so it may only be trusted when there is nothing better;
           * the cached user is better.
           */
          setHasProfile(checkProfileComplete(cached));
        } catch {
          await removeItem(USER_CACHE_KEY);
        }
      }

      /**
       * A cached user with no tokens is not a session.
       *
       * This block used to be skipped entirely when there was no access token,
       * which left the cached user restored above in place. The route guard
       * sees a non-null user and lets the person into the app, where every
       * request answers 401 — observed on the creator dashboard, which
       * rendered "Demo Creator" and ₹0 across the board while ₹1,425 sat
       * funded in escrow. Nothing on screen said the session had gone.
       *
       * An expired access token with a live refresh token is still a session,
       * so the question is whether there is anything left to authenticate
       * with, not whether the access token is present.
       */
      if (!api.hasSession()) {
        if (!cancelled) {
          setUser(null);
          setHasProfile(false);
        }
        await removeItem(USER_CACHE_KEY);
        await removeItem(PROFILE_KEY);
      }

      // Verify token with API
      const token = api.getAccessToken();
      if (token) {
        try {
          const freshUser = await api.getMe();
          if (!cancelled) {
            setUser(freshUser);
            const complete = checkProfileComplete(freshUser);
            setHasProfile(complete);
            await setItem(USER_CACHE_KEY, JSON.stringify(freshUser));
            if (complete) await setItem(PROFILE_KEY, 'true');
          }
        } catch (err) {
          // Only a rejected session should sign the user out. A network
          // failure means we could not ask — opening the app on a train, or
          // with the backend down, used to log people out silently and make
          // them type their password again.
          const rejected = err instanceof ApiError ? err.isAuthFailure : false;
          if (!cancelled && rejected) {
            setUser(null);
            setHasProfile(false);
            await api.clearTokens();
            await removeItem(USER_CACHE_KEY);
            await removeItem(PROFILE_KEY);
          }
          // Otherwise keep the cached user already restored above; the next
          // request will refresh or fail properly once there is a connection.
        }
      }

      if (!cancelled) setReady(true);
    })();

    return () => { cancelled = true; };
  }, []);

  /**
   * Register this device for push, once there is a user to attach it to.
   *
   * Deliberately not awaited by the caller and never allowed to throw: a
   * failure here must not stop someone signing in. The outcome is kept so the
   * notifications screen can say *why* push is not arriving instead of leaving
   * the user to guess — and right now it will say the project has no EAS id,
   * which is true and is the next thing that has to happen.
   */
  const attachPush = useCallback(() => {
    registerForPush()
      .then((result) => {
        setPushState(result);
        if (!result.ok) console.warn('Push not registered:', result.reason);
      })
      .catch(() => {
        setPushState({ ok: false, reason: 'Could not register for notifications.', fixable: 'unknown' });
      });
  }, []);

  /**
   * Establishes a session, or reports that one is still owed a second factor.
   *
   * The pending case must return before `getMe`: there is no session yet, so
   * that call would fail, and treating it as a signed-in user is exactly the
   * bug that made enabling two-factor lock people out of the app.
   */
  const signIn = useCallback(async (email: string, password: string): Promise<SignInResult> => {
    setLoading(true);
    try {
      const result = await api.login(email, password);
      if (result.twoFactorRequired) {
        return { twoFactorRequired: true, pendingToken: result.pendingToken };
      }
      const me = await api.getMe();
      setUser(me);
      const complete = checkProfileComplete(me);
      setHasProfile(complete);
      await setItem(USER_CACHE_KEY, JSON.stringify(me));
      if (complete) await setItem(PROFILE_KEY, 'true');
      attachPush();
      return { twoFactorRequired: false };
    } finally {
      setLoading(false);
    }
  }, [attachPush]);

  /**
   * Finishes a sign-in that was waiting on a second factor.
   *
   * The ticket is handed straight to the API and never stored here; it is not
   * a credential this app can use for anything else.
   */
  const completeTwoFactor = useCallback(
    async (pendingToken: string, proof: { code?: string; recoveryCode?: string }) => {
      setLoading(true);
      try {
        await api.completeTwoFactor(pendingToken, proof);
        const me = await api.getMe();
        setUser(me);
        const complete = checkProfileComplete(me);
        setHasProfile(complete);
        await setItem(USER_CACHE_KEY, JSON.stringify(me));
        if (complete) await setItem(PROFILE_KEY, 'true');
        attachPush();
      } finally {
        setLoading(false);
      }
    },
    [attachPush],
  );

  const signUp = useCallback(async (name: string, email: string, password: string, role: SelectableRole) => {
    setLoading(true);
    try {
      await api.register(name, email, password, role);
      const me = await api.getMe();
      setUser(me);
      setHasProfile(false); // New user always needs profile setup
      await setItem(USER_CACHE_KEY, JSON.stringify(me));
      attachPush();
    } finally {
      setLoading(false);
    }
  }, [attachPush]);

  const googleAuth = useCallback(async (idToken: string) => {
    setLoading(true);
    try {
      const result = await api.googleAuth(idToken);
      if (result.twoFactorRequired) {
        // Google proves identity; it does not satisfy a configured factor.
        return { twoFactorRequired: true as const, pendingToken: result.pendingToken, isNew: false };
      }
      const me = await api.getMe();
      setUser(me);
      const complete = checkProfileComplete(me);
      setHasProfile(result.isNew ? false : complete);
      await setItem(USER_CACHE_KEY, JSON.stringify(me));
      if (!result.isNew && complete) await setItem(PROFILE_KEY, 'true');
      attachPush();
      return { twoFactorRequired: false as const, isNew: Boolean(result.isNew) };
    } finally {
      setLoading(false);
    }
  }, [attachPush]);

  const signOut = useCallback(async () => {
    setLoading(true);
    try {
      await api.logout();
    } catch { /* ignore logout errors */ }
    setUser(null);
    setHasProfile(false);
    await removeItem(USER_CACHE_KEY);
    await removeItem(PROFILE_KEY);
    setLoading(false);
  }, []);

  const completeOnboarding = useCallback(async () => {
    setHasOnboarded(true);
    await setItem(ONBOARDED_KEY, 'true');
  }, []);

  const completeProfileSetup = useCallback(async () => {
    setHasProfile(true);
    await setItem(PROFILE_KEY, 'true');
    // Refresh user data from server
    try {
      const me = await api.getMe();
      setUser(me);
      await setItem(USER_CACHE_KEY, JSON.stringify(me));
    } catch { /* will sync later */ }
  }, []);

  /**
   * Saves a profile change, then reflects it.
   *
   * This only patched React state, so every screen calling it showed the new
   * name immediately and lost it on the next launch — the edit looked like it
   * worked and never left the device. The optimistic update is kept because
   * the screen should feel instant; what is new is that it is followed by a
   * write, and rolled back if the write fails rather than lying about it.
   */
  const updateUser = useCallback(async (patch: Partial<User>) => {
    const previous = user;
    setUser(prev => (prev ? { ...prev, ...patch } : null));
    try {
      const saved = await api.updateMe(patch as Record<string, unknown>);
      setUser(saved as User);
      await setItem(USER_CACHE_KEY, JSON.stringify(saved));
    } catch (err) {
      setUser(previous);
      throw err;
    }
  }, [user]);

  const refreshUser = useCallback(async () => {
    try {
      const me = await api.getMe();
      setUser(me);
      await setItem(USER_CACHE_KEY, JSON.stringify(me));
    } catch { /* silent */ }
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, ready, hasOnboarded, hasProfile, loading, pushState, signIn, completeTwoFactor, signUp, googleAuth, signOut, completeOnboarding, completeProfileSetup, updateUser, refreshUser }),
    [user, ready, hasOnboarded, hasProfile, loading, pushState, signIn, completeTwoFactor, signUp, googleAuth, signOut, completeOnboarding, completeProfileSetup, updateUser, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
