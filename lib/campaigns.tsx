import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { campaigns as seed, type Campaign, type CampaignStatus } from '@/constants/mockData';
import { palette } from '@/constants/theme';
import { fromMinor, moneyShort, parseMoney, toMinor } from './money';
import { api } from './api';
import { useAuth } from './auth';
import { scopedKey, usePersistedState } from './usePersistedState';

const STORAGE_KEY = 'instilify.campaigns';

/** One thing the creator has to make. */
export type CampaignDeliverable = {
  format: string;
  quantity: number;
  platform?: string;
  notes?: string;
};

export type NewCampaign = {
  title: string;
  brand: string;
  budget: string;
  slots: string;
  status: CampaignStatus;
  description?: string;
  /**
   * The brief. A campaign used to be a title, a budget and a slot count, so a
   * creator applying had no idea what they were agreeing to make — and the
   * offer that followed was a rupee figure attached to a slogan.
   */
  brief?: string;
  platforms?: string[];
  deliverables?: CampaignDeliverable[];
  dos?: string[];
  donts?: string[];
  applicationDeadline?: string;
  endDate?: string;
};

type CampaignsState = {
  campaigns: Campaign[];
  /** Persists to the server when reachable; always updates locally. */
  addCampaign: (input: NewCampaign) => Promise<Campaign>;
  /** 'server' when the list came from the API, 'offline' when it is seed data. */
  /** `expired` is a rejected session; `offline` is a server never reached. */
  source: 'loading' | 'server' | 'offline' | 'expired';
  reload: () => void;
};

const CampaignsContext = createContext<CampaignsState | null>(null);

/** The four the create form offers, mapped back to what the server stores. */
const TO_SERVER_STATUS: Record<string, string> = {
  Active: 'ACTIVE',
  Open: 'REVIEW',
  Draft: 'DRAFT',
  Done: 'DRAFT',
};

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
    // budgetTotal arrives in paise. Formatting it as though it were rupees
    // showed a ₹15,000 campaign as ₹15L — a hundredfold overstatement on
    // every card in the list.
    budget: moneyShort(fromMinor(Number(c.budgetTotal ?? 0))),
    creators: `${c.acceptedCount ?? 0}/${slots}`,
    progress: slots > 0 ? Math.min(1, (c.acceptedCount ?? 0) / slots) : 0,
  };
}

/** "15000" / "₹15,000" / "15k" -> "₹15K" for the card's budget chip. */
export function formatBudget(raw: string): string {
  return moneyShort(parseMoney(raw));
}

export function CampaignsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const isBrand = user?.role === 'BRAND';
  // Survives a reload, so a campaign the user just created is still there.
  // Scoped per account so signing in as someone else never shows their data.
  const [campaigns, setCampaigns] = usePersistedState<Campaign[]>(scopedKey(STORAGE_KEY, user?.email), seed);
  const [source, setSource] = useState<'loading' | 'server' | 'offline' | 'expired'>('loading');
  const [nonce, setNonce] = useState(0);

  // Real campaigns when the API answers; the persisted/seed list otherwise, so
  // the screen still works while the backend is not running.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        /**
         * A brand's Campaigns tab is *their* campaigns.
         *
         * This called the public marketplace list for everyone, so a brand
         * managing "your campaigns" was looking at page one of every campaign
         * on the platform, competitors included — and every action on one of
         * them came back 403. `getMyCampaigns` existed and had no callers at
         * all. Creators keep the marketplace, which is what the tab means for
         * them; their own applications live on `/my-applications`.
         */
        const res = (isBrand
          ? await api.getMyCampaigns()
          : await api.getCampaigns()) as { campaigns?: ServerCampaign[] };
        if (cancelled) return;
        const list = (res?.campaigns ?? []).map(fromServer);
        // An empty account is a real answer — don't fall back over it.
        setCampaigns(list);
        setSource('server');
      } catch (err) {
        /* The campaigns tab renders seed listings when this fails, and it says
           so — but "couldn't reach the server" is the wrong thing to say when
           the server answered 401. Only one of those is fixed by waiting. */
        const rejected =
          typeof err === 'object' && err !== null && 'isAuthFailure' in err
            ? Boolean((err as { isAuthFailure?: boolean }).isAuthFailure)
            : false;
        if (!cancelled) setSource(rejected ? 'expired' : 'offline');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nonce, user?.email, isBrand]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const addCampaign = useCallback(
    async (input: NewCampaign): Promise<Campaign> => {
      const slots = Math.max(1, parseInt(input.slots, 10) || 1);
      // The field is typed in rupees and the API stores paise. Sending the raw
      // number understated every budget by a factor of a hundred, so a ₹15,000
      // campaign was created with ₹150 in it. `parseMoney` also accepts the
      // "15k" and "₹15,000" forms the field allows.
      const budgetTotal = toMinor(parseMoney(input.budget));

      const local: Campaign = {
        id: `c_${Date.now()}`,
        title: input.title.trim(),
        brand: input.brand.trim(),
        status: input.status,
        budget: formatBudget(input.budget),
        creators: `0/${slots}`,
        progress: 0,
      };

      // Show it immediately, then reconcile with whatever the server returns —
      // the created row carries the real id that detail screens need.
      setCampaigns((prev) => [local, ...prev]);

      try {
        const saved = (await api.createCampaign({
          title: local.title,
          /**
           * The status the form actually asked for.
           *
           * This was never sent, so the server's default — DRAFT — won every
           * time while the success toast said "is now active". The brand then
           * could not be invited to or applied to, and nothing said why.
           */
          status: TO_SERVER_STATUS[input.status] ?? 'DRAFT',
          // The brand is taken from the authenticated session server-side, so
          // putting its name here just wrote it into the campaign's public
          // description.
          description: input.description?.trim() || local.title,
          budgetTotal,
          maxCreators: slots,
          // The brief, which the server has always had columns for.
          ...(input.brief?.trim() && { brief: input.brief.trim() }),
          ...(input.platforms?.length && { platforms: input.platforms }),
          ...(input.deliverables?.length && { deliverables: input.deliverables }),
          ...(input.dos?.length && { dos: input.dos }),
          ...(input.donts?.length && { donts: input.donts }),
          ...(input.applicationDeadline && { applicationDeadline: input.applicationDeadline }),
          ...(input.endDate && { endDate: input.endDate }),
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
