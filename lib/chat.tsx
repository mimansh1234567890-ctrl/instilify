import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import {
  conversations as conversationSeed,
  defaultThread,
  threads as threadSeed,
  type Conversation,
  type Message,
} from '@/constants/mockData';
import { api } from './api';
import { chatSocket } from './chatSocket';
import { showToast } from '@/components/Toast';
import { useAuth } from './auth';
import { scopedKey, usePersistedState } from './usePersistedState';

const CONVOS_KEY = 'instilify.conversations';
const THREADS_KEY = 'instilify.threads';

/** Cap per thread — the native store is the keychain, not a database. */
const MAX_STORED_MESSAGES = 50;

type ServerMessage = {
  id: string;
  senderId: string;
  content?: string | null;
  text?: string | null;
  createdAt: string;
};

/** Maps an API message onto the bubble shape, from the current user's side. */
function messageFromServer(m: ServerMessage, myUserId: string | undefined): Message {
  return {
    id: m.id,
    from: m.senderId === myUserId ? 'me' : 'them',
    text: m.content ?? m.text ?? '',
    time: new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
  };
}

type ServerConversation = {
  id: string;
  members: { userId: string; user: { id: string; name: string; avatarUrl?: string | null } }[];
  messages: { text?: string | null; content?: string | null; createdAt: string }[];
  unreadCount: number;
  updatedAt: string;
};

/** Short relative time — "2m", "3h", "1d" — matching the seed data's format. */
function ago(iso: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

/**
 * Maps an API conversation onto the row shape the list already renders.
 * A conversation is named after the *other* member, not the whole member list.
 */
function conversationFromServer(c: ServerConversation, myUserId: string | undefined, i: number): Conversation {
  const other = c.members.find((m) => m.userId !== myUserId)?.user;
  const last = c.messages?.[0];
  const palettes: Conversation['colors'][] = [
    ['#7c5cfc', '#a78bfa'], ['#30e8bd', '#22d3ee'], ['#f0a8d0', '#fca5a5'],
    ['#ffb347', '#fcd34d'], ['#3b82f6', '#818cf8'], ['#30e8bd', '#7c5cfc'],
  ];
  return {
    id: c.id,
    name: other?.name ?? 'Conversation',
    msg: last?.text ?? last?.content ?? 'No messages yet',
    time: ago(c.updatedAt),
    unread: c.unreadCount ?? 0,
    // Filled in from live presence below. Hardcoded false meant every
    // conversation showed the other person as offline forever, including
    // someone typing on the other side of the same socket.
    online: false,
    otherUserId: other?.id ?? null,
    colors: palettes[i % palettes.length],
  };
}

type ChatState = {
  conversations: Conversation[];
  /** Messages for a thread, seeded on first access. */
  threadFor: (id: string) => Message[];
  sendMessage: (id: string, text: string) => void;
  markRead: (id: string) => void;
  totalUnread: number;
  source: 'loading' | 'server' | 'offline';
  /** Pulls a thread's real history; no-op when the API is unreachable. */
  loadThread: (id: string) => Promise<void>;
};

const ChatContext = createContext<ChatState | null>(null);

function clockNow(): string {
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function ChatProvider({ children }: { children: ReactNode }) {
  // Previously each screen held its own copy: the conversation screen's sent
  // messages vanished on back, the list preview never moved, and the tab badge
  // never cleared. One store keeps all three in sync.
  const { user } = useAuth();
  const [conversations, setConversations] = usePersistedState<Conversation[]>(
    scopedKey(CONVOS_KEY, user?.email),
    conversationSeed
  );
  const [threads, setThreads] = usePersistedState<Record<string, Message[]>>(
    scopedKey(THREADS_KEY, user?.email),
    threadSeed
  );
  const [source, setSource] = useState<'loading' | 'server' | 'offline'>('loading');
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);

  /**
   * The websocket was fully written and never connected.
   *
   * Sending only appended to local state, so a message looked delivered, never
   * reached the server, and was gone on the other side entirely — and on this
   * side as soon as storage was cleared.
   */
  useEffect(() => {
    if (!user?.id) return;
    chatSocket.connect();

    const offOnline = chatSocket.on('userOnline', ({ userId }: { userId: string }) => {
      setOnlineUsers((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
    });
    const offOffline = chatSocket.on('userOffline', ({ userId }: { userId: string }) => {
      setOnlineUsers((prev) => prev.filter((u) => u !== userId));
    });

    const off = chatSocket.on('newMessage', (m: any) => {
      const conversationId = m?.conversationId;
      if (!conversationId) return;
      const incoming: Message = {
        id: m.id,
        from: m.senderId === user.id ? 'me' : 'them',
        text: m.content ?? m.text ?? '',
        time: clockNow(),
      };
      setThreads((prev) => {
        const existing = prev[conversationId] ?? [];
        // The sender already appended this optimistically; the server's copy
        // arrives with the real id, so match on text to replace rather than
        // show it twice.
        const pendingIdx = existing.findIndex(
          (x) => x.from === 'me' && x.id.startsWith('m_') && x.text === incoming.text,
        );
        const next = pendingIdx >= 0
          ? existing.map((x, i) => (i === pendingIdx ? incoming : x))
          : existing.some((x) => x.id === incoming.id) ? existing : [...existing, incoming];
        return { ...prev, [conversationId]: next.slice(-MAX_STORED_MESSAGES) };
      });
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId
          ? { ...c, msg: incoming.text, time: 'now', unread: incoming.from === 'them' ? c.unread + 1 : c.unread }
          : c)),
      );
    });

    return () => {
      off?.();
      offOnline?.();
      offOffline?.();
      chatSocket.disconnect();
    };
  }, [user?.id, setThreads, setConversations]);

  // Real conversations when the API answers; the persisted list otherwise.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = (await api.getConversations()) as ServerConversation[];
        if (cancelled) return;
        setConversations(list.map((c, i) => conversationFromServer(c, user?.id, i)));
        setSource('server');
      } catch {
        if (!cancelled) setSource('offline');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.email]);

  /**
   * An empty conversation is empty.
   *
   * This fell back to `defaultThread`, so every conversation nobody had
   * written in yet opened showing "Hey! Great to connect on Instilify 👋" as
   * though the other person had said it. Two people could each see a greeting
   * from the other that neither had sent.
   */
  const threadFor = useCallback((id: string) => threads[id] ?? [], [threads]);

  const loadThread = useCallback(
    async (id: string) => {
      try {
        const res = (await api.getMessages(id)) as ServerMessage[] | { messages?: ServerMessage[] };
        const list = Array.isArray(res) ? res : (res?.messages ?? []);
        // Only replace on a real answer — an empty array from a failed call
        // would otherwise wipe a thread the user can still read offline.
        if (list.length === 0) return;
        setThreads((prev) => ({
          ...prev,
          [id]: list.map((m) => messageFromServer(m, user?.id)).slice(-MAX_STORED_MESSAGES),
        }));
      } catch {
        // Offline: keep whatever is already cached for this thread.
      }
    },
    [setThreads, user?.id]
  );

  const sendMessage = useCallback((id: string, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const message: Message = { id: `m_${Date.now()}`, from: 'me', text: trimmed, time: clockNow() };

    // Optimistic, then actually send. The server's copy comes back over the
    // socket and replaces this row.
    setThreads((prev) => ({
      ...prev,
      [id]: [...(prev[id] ?? []), message].slice(-MAX_STORED_MESSAGES),
    }));
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, msg: trimmed, time: 'now' } : c)));

    if (chatSocket.isConnected) {
      chatSocket.sendMessage(id, trimmed);
    } else {
      /**
       * Fall back to HTTP.
       *
       * The gateway used to be the only write path, so a dropped socket — a
       * flaky train, a backgrounded app, a proxy that will not upgrade — meant
       * a user could read a conversation and simply not reply. The optimistic
       * row above already looks sent; this makes it true. The server
       * broadcasts it to anyone still connected, so the other side sees it
       * without reloading.
       */
      api
        .sendMessageHttp(id, trimmed)
        .catch(() =>
          showToast('error', 'Not sent', 'No connection — try again when you are back online.'),
        );
    }
  }, [setThreads, setConversations]);

  const markRead = useCallback((id: string) => {
    // Server-side too. Clearing it only locally meant the badge returned on
    // the next refetch, and the other party never saw the read receipt.
    if (chatSocket.isConnected) chatSocket.markRead(id);

    setConversations((prev) => {
      // Returning the same array when nothing changes keeps this safe to call
      // from an effect without re-triggering renders.
      if (!prev.some((c) => c.id === id && c.unread > 0)) return prev;
      return prev.map((c) => (c.id === id ? { ...c, unread: 0 } : c));
    });
  }, []);

  const totalUnread = useMemo(() => conversations.reduce((sum, c) => sum + c.unread, 0), [conversations]);

  const withPresence = useMemo(
    () => conversations.map((c) => ({
      ...c,
      online: c.otherUserId ? onlineUsers.includes(c.otherUserId) : false,
    })),
    [conversations, onlineUsers],
  );

  const value = useMemo<ChatState>(
    () => ({ conversations: withPresence, threadFor, sendMessage, markRead, totalUnread, source, loadThread }),
    [withPresence, threadFor, sendMessage, markRead, totalUnread, source, loadThread]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatState {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside <ChatProvider>');
  return ctx;
}
