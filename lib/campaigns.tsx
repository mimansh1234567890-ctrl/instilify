import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { campaigns as seed, type Campaign, type CampaignStatus } from '@/constants/mockData';
import { palette } from '@/constants/theme';
import { api } from './api';
import { useAuth } from './auth';
import { scopedKey, usePersistedState } from './usePersistedState';

const STORAGE_KEY = 'instilify.campaigns';

export type NewCampaign = {
  title: string;
  brand: string;
  budget: string;
  slots: string;
  status: CampaignStatus;
};

type CampaignsState = {
  campaigns: Campaign[];
  /** Persists to the server when reachable; always updates locally. */
  addCampaign: (input: NewCampaign) => Promise<Campaign>;
  /** 'server' when the list came from the API, 'offline' when it is seed data. */
  source: 'loading' | 'server' | 'offline';
  reload: () => void;
};

const CampaignsContext = createContext<CampaignsState | null>(null);

const ACCENTS = [palette.mint, palette.primary, palette.amber, palette.pink, palette.blue];

/** Prisma's CampaignStatus has seven values; the UI filters on four. */
const STATUS_MAP: Record<string, CampaignStatus> = {
  ACTIVE: 'Active',
  REVIEW: 'Open',
  DRAFT: 'Draft',
  PAUSED: 'Draft',
  COMPLETED: 'Done',
  CANCELLED: 'Done',
  ARCHIVED: 'Done',
};

type ServerCampaign = {
  id: string;
  title: string;
  brand?: { name?: string } | null;
  status: string;
  budgetTotal: number;
  acceptedCount: number;
  maxCreators: number;
};

/** Maps one API campaign onto the shape the cards already render. */
export function fromServer(c: ServerCampaign, i = 0): Campaign {
  const slots = c.maxCreators || 1;
  return {
    id: c.id,
    title: c.title,
    brand: c.brand?.name ?? 'Unknown brand',
    status: STATUS_MAP[c.status] ?? 'Draft',
    budget: formatBudget(String(c.budgetTotal ?? 0)),
    creators: `${c.acceptedCount ?? 0}/${slots}`,
    progress: slots > 0 ? Math.min(1, (c.acceptedCount ?? 0) / slots) : 0,
    accent: ACCENTS[i % ACCENTS.length],
  };
}

/** "15000" / "$15,000" / "15k" -> "$15K" for the card's budget chip. */
export function formatBudget(raw: string): string {
  const numeric = Number(raw.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(numeric) || numeric <= 0) return '$0';
  if (numeric >= 1000) {
    const k = numeric / 1000;
    return `$${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return `$${numeric}`;
}

export function CampaignsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // Survives a reload, so a campaign the user just created is still there.
  // Scoped per account so signing in as someone else never shows their data.
  const [campaigns, setCampaigns] = usePersistedState<Campaign[]>(scopedKey(STORAGE_KEY, user?.email), seed);
  const [source, setSource] = useState<'loading' | 'server' | 'offline'>('loading');
  const [nonce, setNonce] = useState(0);

  // Real campaigns when the API answers; the persisted/seed list otherwise, so
  // the screen still works while the backend is not running.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = (await api.getCampaigns()) as { campaigns?: ServerCampaign[] };
        if (cancelled) return;
        const list = (res?.campaigns ?? []).map(fromServer);
        // An empty account is a real answer — don't fall back over it.
        setCampaigns(list);
        setSource('server');
      } catch {
        if (!cancelled) setSource('offline');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nonce, user?.email]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const addCampaign = useCallback(
    async (input: NewCampaign): Promise<Campaign> => {
      const slots = Math.max(1, parseInt(input.slots, 10) || 1);
      const budgetTotal = Number(input.budget.replace(/[^0-9.]/g, '')) || 0;

      const local: Campaign = {
        id: `c_${Date.now()}`,
        title: input.title.trim(),
        brand: input.brand.trim(),
        status: input.status,
        budget: formatBudget(input.budget),
        creators: `0/${slots}`,
        progress: 0,
        accent: ACCENTS[Math.floor(Math.random() * ACCENTS.length)],
      };

      // Show it immediately, then reconcile with whatever the server returns —
      // the created row carries the real id that detail screens need.
      setCampaigns((prev) => [local, ...prev]);

      try {
        const saved = (await api.createCampaign({
          title: local.title,
          description: local.brand,
          budgetTotal,
          maxCreators: slots,
        })) as ServerCampaign;
        const mapped = fromServer(saved);
        setCampaigns((prev) => prev.map((c) => (c.id === local.id ? mapped : c)));
        return mapped;
      } catch {
        // Offline: the optimistic row stays, and persists locally.
        return local;
      }
    },
    [setCampaigns]
  );

  const value = useMemo<CampaignsState>(
    () => ({ campaigns, addCampaign, source, reload }),
    [campaigns, addCampaign, source, reload]
  );

  return <CampaignsContext.Provider value={value}>{children}</CampaignsContext.Provider>;
}

export function useCampaigns(): CampaignsState {
  const ctx = useContext(CampaignsContext);
  if (!ctx) throw new Error('useCampaigns must be used inside <CampaignsProvider>');
  return ctx;
}
