"use client";

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { brandApi, rupees, type BrandCampaign } from '@/lib/brand-api';

/**
 * Every campaign this brand is running, and how full each one is.
 *
 * Fill is the headline because it is the promise: a brand asked for eight
 * creators, and the only question that matters is whether it got eight. Spend
 * is second — a campaign can be full and have released nothing.
 */

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-emerald-500/15 text-emerald-400',
  DRAFT: 'bg-neutral-700/40 text-neutral-300',
  REVIEW: 'bg-amber-500/15 text-amber-400',
  PAUSED: 'bg-amber-500/15 text-amber-400',
  COMPLETED: 'bg-sky-500/15 text-sky-400',
  CANCELLED: 'bg-neutral-700/40 text-neutral-400',
};

export default function BrandCampaigns() {
  const [campaigns, setCampaigns] = useState<BrandCampaign[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    brandApi
      .campaigns()
      .then((res) => {
        // `findAll` has been both shapes across the API's life; accept either
        // rather than rendering an empty list when it is the other one.
        const list = Array.isArray(res) ? res : (res.campaigns ?? []);
        setCampaigns(list);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load campaigns'));
  }, []);

  if (error) {
    return (
      <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-6 text-red-400">
        {error}
      </div>
    );
  }

  if (campaigns === null) {
    return <p className="text-neutral-500 text-sm">Loading campaigns…</p>;
  }

  if (campaigns.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-800 bg-neutral-900 p-10 text-center">
        <h2 className="text-lg font-semibold">No campaigns yet</h2>
        <p className="text-neutral-400 mt-2 text-sm leading-relaxed max-w-md mx-auto">
          Briefs are written in the Instilify app today. Once one is live it appears here, with
          its applicants and the money held against it.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Campaigns</h1>
        <p className="text-neutral-400 text-sm mt-1">
          {campaigns.length} campaign{campaigns.length === 1 ? '' : 's'}
        </p>
      </div>

      <div className="grid gap-3">
        {campaigns.map((c) => {
          const filled = c.maxCreators > 0 ? c.acceptedCount / c.maxCreators : null;
          return (
            <Link
              key={c.id}
              href={`/brand/campaigns/${c.id}`}
              className="block rounded-xl border border-neutral-800 bg-neutral-900 p-5 hover:border-neutral-700 transition-colors"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-medium truncate">{c.title}</h2>
                  <p className="text-neutral-400 text-sm mt-1 line-clamp-2">{c.description}</p>
                </div>
                <span
                  className={`shrink-0 text-[11px] font-semibold tracking-wide px-2 py-1 rounded ${
                    STATUS_STYLE[c.status] ?? 'bg-neutral-700/40 text-neutral-300'
                  }`}
                >
                  {c.status}
                </span>
              </div>

              <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                <div>
                  <dt className="text-neutral-500 text-xs">Creators</dt>
                  <dd className="mt-0.5 tabular-nums">
                    {c.acceptedCount} of {c.maxCreators}
                    {/* The share is shown only when there is a target to divide
                        by. `maxCreators` has a default, but a campaign edited
                        to zero would otherwise read as Infinity%. */}
                    {filled !== null && (
                      <span className="text-neutral-500"> · {Math.round(filled * 100)}%</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500 text-xs">Applicants</dt>
                  <dd className="mt-0.5 tabular-nums">{c.applicationCount}</dd>
                </div>
                <div>
                  <dt className="text-neutral-500 text-xs">Budget</dt>
                  <dd className="mt-0.5 tabular-nums">{rupees(c.budgetTotal)}</dd>
                </div>
                <div>
                  <dt className="text-neutral-500 text-xs">Spent</dt>
                  <dd className="mt-0.5 tabular-nums">{rupees(c.budgetSpent)}</dd>
                </div>
              </dl>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
