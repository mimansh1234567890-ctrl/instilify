import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';

import { notifications as seed, type Notification } from '@/constants/mockData';
import { useAuth } from './auth';
import { scopedKey, usePersistedState } from './usePersistedState';

const STORAGE_KEY = 'instilify.notifications';

type NotificationsState = {
  notifications: Notification[];
  unreadCount: number;
  markRead: (id: string) => void;
  markAllRead: () => void;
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

  const markRead = useCallback(
    (id: string) => {
      setNotifications((prev) => {
        if (!prev.some((n) => n.id === id && !n.read)) return prev;
        return prev.map((n) => (n.id === id ? { ...n, read: true } : n));
      });
    },
    [setNotifications]
  );

  const markAllRead = useCallback(() => {
    setNotifications((prev) => (prev.every((n) => n.read) ? prev : prev.map((n) => ({ ...n, read: true }))));
  }, [setNotifications]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const value = useMemo<NotificationsState>(
    () => ({ notifications, unreadCount, markRead, markAllRead }),
    [notifications, unreadCount, markRead, markAllRead]
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsState {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error('useNotifications must be used inside <NotificationsProvider>');
  return ctx;
}
