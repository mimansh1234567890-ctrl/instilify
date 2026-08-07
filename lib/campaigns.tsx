import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';

import { campaigns as seed, type Campaign, type CampaignStatus } from '@/constants/mockData';
import { palette } from '@/constants/theme';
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
  addCampaign: (input: NewCampaign) => Campaign;
};

const CampaignsContext = createContext<CampaignsState | null>(null);

const ACCENTS = [palette.mint, palette.primary, palette.amber, palette.pink, palette.blue];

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

  const addCampaign = useCallback((input: NewCampaign): Campaign => {
    const slots = Math.max(1, parseInt(input.slots, 10) || 1);
    const created: Campaign = {
      id: `c_${Date.now()}`,
      title: input.title.trim(),
      brand: input.brand.trim(),
      status: input.status,
      budget: formatBudget(input.budget),
      creators: `0/${slots}`,
      progress: 0,
      accent: ACCENTS[Math.floor(Math.random() * ACCENTS.length)],
    };
    setCampaigns((prev) => [created, ...prev]);
    return created;
  }, []);

  const value = useMemo<CampaignsState>(() => ({ campaigns, addCampaign }), [campaigns, addCampaign]);

  return <CampaignsContext.Provider value={value}>{children}</CampaignsContext.Provider>;
}

export function useCampaigns(): CampaignsState {
  const ctx = useContext(CampaignsContext);
  if (!ctx) throw new Error('useCampaigns must be used inside <CampaignsProvider>');
  return ctx;
}
