import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';

import {
  conversations as conversationSeed,
  defaultThread,
  threads as threadSeed,
  type Conversation,
  type Message,
} from '@/constants/mockData';
import { useAuth } from './auth';
import { scopedKey, usePersistedState } from './usePersistedState';

const CONVOS_KEY = 'instilify.conversations';
const THREADS_KEY = 'instilify.threads';

/** Cap per thread — the native store is the keychain, not a database. */
const MAX_STORED_MESSAGES = 50;

type ChatState = {
  conversations: Conversation[];
  /** Messages for a thread, seeded on first access. */
  threadFor: (id: string) => Message[];
  sendMessage: (id: string, text: string) => void;
  markRead: (id: string) => void;
  totalUnread: number;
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

  const threadFor = useCallback((id: string) => threads[id] ?? defaultThread, [threads]);

  const sendMessage = useCallback((id: string, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const message: Message = { id: `m_${Date.now()}`, from: 'me', text: trimmed, time: clockNow() };

    setThreads((prev) => ({
      ...prev,
      [id]: [...(prev[id] ?? defaultThread), message].slice(-MAX_STORED_MESSAGES),
    }));
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, msg: trimmed, time: 'now' } : c)));
  }, []);

  const markRead = useCallback((id: string) => {
    setConversations((prev) => {
      // Returning the same array when nothing changes keeps this safe to call
      // from an effect without re-triggering renders.
      if (!prev.some((c) => c.id === id && c.unread > 0)) return prev;
      return prev.map((c) => (c.id === id ? { ...c, unread: 0 } : c));
    });
  }, []);

  const totalUnread = useMemo(() => conversations.reduce((sum, c) => sum + c.unread, 0), [conversations]);

  const value = useMemo<ChatState>(
    () => ({ conversations, threadFor, sendMessage, markRead, totalUnread }),
    [conversations, threadFor, sendMessage, markRead, totalUnread]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatState {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside <ChatProvider>');
  return ctx;
}
