import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { notifications as seed, type NotifType, type Notification } from '@/constants/mockData';
import { api } from './api';
import { useAuth } from './auth';
import { scopedKey, usePersistedState } from './usePersistedState';

const STORAGE_KEY = 'instilify.notifications';

type ServerNotification = {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  /** `{ applicationId, campaignId, escrowId, milestoneId, … }` — see below. */
  data?: Record<string, unknown> | null;
};

/** Prisma's nine NotificationType values onto the five filter chips. */
const TYPE_MAP: Record<string, NotifType> = {
  PAYMENT: 'payment',
  ESCROW: 'payment',
  CAMPAIGN: 'campaign',
  MILESTONE: 'campaign',
  CONTRACT: 'campaign',
  // An invitation or an application is about a campaign, not a social event —
  // it was landing under the "social" chip beside chat messages.
  APPLICATION: 'campaign',
  OFFER: 'campaign',
  MESSAGE: 'social',
  REVIEW: 'social',
  SYSTEM: 'system',
};

function ago(iso: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs > 1 ? 's' : ''} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days > 1 ? 's' : ''} ago`;
}

function fromServer(n: ServerNotification): Notification {
  return {
    id: n.id,
    type: TYPE_MAP[n.type] ?? 'system',
    title: n.title,
    body: n.body,
    time: ago(n.createdAt),
    read: n.read,
    // Kept, so a tap can reach the thing the notification is about.
    data: n.data ?? undefined,
    serverType: n.type,
  };
}

type NotificationsState = {
  notifications: Notification[];
  unreadCount: number;
  /** Refetch. The list was otherwise frozen until the process restarted. */
  reload: () => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  source: 'loading' | 'server' | 'offline';
};

const NotificationsContext = createContext<NotificationsState | null>(null);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // Shared so the Profile badge and the Notifications screen can't disagree
  // about how many are unread.
  const [notifications, setNotifications] = usePersistedState<Notification[]>(
    scopedKey(STORAGE_KEY, user?.email),
    seed
  );
  const [source, setSource] = useState<'loading' | 'server' | 'offline'>('loading');
  const [nonce, setNonce] = useState(0);

  /**
   * Fetched once per session was the whole story: the list and the badge were
   * frozen until the process restarted, so an invitation that arrived while
   * the app was open simply never appeared. `reload` lets the notifications
   * screen refetch when it comes into view.
   */
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = (await api.getNotifications()) as { notifications?: ServerNotification[] } | ServerNotification[];
        if (cancelled) return;
        const list = Array.isArray(res) ? res : (res?.notifications ?? []);
        setNotifications(list.map(fromServer));
        setSource('server');
      } catch {
        if (!cancelled) setSource('offline');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.email, nonce]);

  const markRead = useCallback(
    (id: string) => {
      setNotifications((prev) => {
        if (!prev.some((n) => n.id === id && !n.read)) return prev;
        return prev.map((n) => (n.id === id ? { ...n, read: true } : n));
      });
      setServerUnread((n) => (n === null ? n : Math.max(0, n - 1)));
      // Optimistic locally; the server call is best-effort so an offline tap
      // still clears the dot instead of appearing to do nothing.
      api.markNotificationRead(id).catch(() => {});
    },
    [setNotifications]
  );

  const markAllRead = useCallback(() => {
    setNotifications((prev) => (prev.every((n) => n.read) ? prev : prev.map((n) => ({ ...n, read: true }))));
    setServerUnread(0);
    api.markAllNotificationsRead().catch(() => {});
  }, [setNotifications]);

  /**
   * Counted from the page we hold, which is only the first page.
   *
   * `getUnreadCount` exists on the server and was never called, so anyone
   * with more unread notifications than fit in one fetch saw a badge that
   * stopped counting at a page boundary.
   *
   * The server number is authoritative when it answers, and marking one read
   * decrements it on the spot rather than waiting for a refetch — otherwise
   * the badge sits at its old value until the next round trip, which is worse
   * than the undercount this replaced.
   */
  const localUnread = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  const [serverUnread, setServerUnread] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = (await api.getUnreadCount()) as { count?: number } | number;
        if (cancelled) return;
        setServerUnread(typeof res === 'number' ? res : (res?.count ?? null));
      } catch {
        // Offline: fall back to counting what we hold.
        if (!cancelled) setServerUnread(null);
      }
    })();
    return () => { cancelled = true; };
  }, [notifications.length, user?.id]);

  const unreadCount = serverUnread ?? localUnread;

  const value = useMemo<NotificationsState>(
    () => ({ notifications, unreadCount, markRead, markAllRead, source, reload }),
    [notifications, unreadCount, markRead, markAllRead, source, reload]
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsState {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error('useNotifications must be used inside <NotificationsProvider>');
  return ctx;
}
