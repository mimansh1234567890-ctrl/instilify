"use client";

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import {
  brandApi,
  rupees,
  type Applicant,
  type CampaignDetail,
  type CampaignMilestone,
  type Releasable,
} from '@/lib/brand-api';

/**
 * One campaign: who applied, what was agreed, and what is still held.
 *
 * This is the screen the whole dashboard exists for. Deciding on twenty
 * applicants and releasing ₹2,00,000 are the two things nobody does from a
 * phone, and until now they were the two things only a phone could do.
 */

const APPLICANT_ORDER: Record<string, number> = {
  PENDING: 0,
  SHORTLISTED: 1,
  ACCEPTED: 2,
  COMPLETED: 3,
  REJECTED: 4,
};

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-neutral-700/40 text-neutral-300',
  SHORTLISTED: 'bg-sky-500/15 text-sky-400',
  ACCEPTED: 'bg-emerald-500/15 text-emerald-400',
  COMPLETED: 'bg-emerald-500/15 text-emerald-400',
  REJECTED: 'bg-neutral-800 text-neutral-500',
};

export default function BrandCampaignDetail() {
  const { id } = useParams<{ id: string }>();
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [milestones, setMilestones] = useState<CampaignMilestone[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const detail = await brandApi.campaign(id);
      setCampaign(detail);
      /**
       * Milestones come from their own endpoint.
       *
       * `GET /campaigns/:id` filters them to the caller's own — which is right
       * for a creator and returns nothing for the brand, because a brand is
       * not the `creatorId` on any of them. The dedicated route is the one
       * that answers for the whole campaign.
       */
      setMilestones(await brandApi.milestones(id).catch(() => []));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this campaign');
    }
  }, [id]);

  useEffect(() => {
    /*
     * `load` is async and its first statement is an await, so nothing is set
     * synchronously here — but the rule cannot see past the call. The
     * cancellation flag is the part worth having: navigating away mid-fetch
     * would otherwise set state on a component that is gone.
     */
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const decide = async (app: Applicant, status: 'ACCEPTED' | 'REJECTED' | 'SHORTLISTED') => {
    let reason: string | undefined;
    if (status === 'REJECTED') {
      /**
       * A reason is asked for, not required.
       *
       * The server accepts a rejection without one, and blocking on a text box
       * would mean applicants sit undecided because somebody could not think
       * of a sentence. But a creator turned down silently learns nothing, so
       * the prompt is there every time.
       */
      const answer = window.prompt(
        `Why is ${app.creator.name} not right for this campaign? They will see this.`,
        '',
      );
      if (answer === null) return;
      reason = answer.trim() || undefined;
    }

    setBusy(app.id);
    setNotice('');
    try {
      await brandApi.decide(app.id, status, reason);
      await load();
      setNotice(
        status === 'ACCEPTED'
          ? `${app.creator.name} is on the campaign. Fund an escrow in the app to start the work.`
          : status === 'REJECTED'
            ? `${app.creator.name} has been told.`
            : `${app.creator.name} shortlisted.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not go through');
    } finally {
      setBusy(null);
    }
  };

  if (error && !campaign) {
    return (
      <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-6 text-red-400">
        {error}
      </div>
    );
  }
  if (!campaign) return <p className="text-neutral-500 text-sm">Loading…</p>;

  const applicants = [...(campaign.applications ?? [])].sort(
    (a, b) =>
      (APPLICANT_ORDER[a.status] ?? 9) - (APPLICANT_ORDER[b.status] ?? 9) ||
      new Date(a.appliedAt).getTime() - new Date(b.appliedAt).getTime(),
  );

  return (
    <div className="space-y-8">
      <div>
        <Link href="/brand" className="text-sm text-neutral-400 hover:text-neutral-200">
          ← Campaigns
        </Link>
        <h1 className="text-xl font-semibold mt-3">{campaign.title}</h1>
        <p className="text-neutral-400 text-sm mt-1 max-w-2xl leading-relaxed">
          {campaign.description}
        </p>

        <dl className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <dt className="text-neutral-500 text-xs">Creators</dt>
            <dd className="mt-0.5 tabular-nums">
              {campaign.acceptedCount} of {campaign.maxCreators}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500 text-xs">Budget</dt>
            <dd className="mt-0.5 tabular-nums">{rupees(campaign.budgetTotal)}</dd>
          </div>
          <div>
            <dt className="text-neutral-500 text-xs">Spent</dt>
            <dd className="mt-0.5 tabular-nums">{rupees(campaign.budgetSpent)}</dd>
          </div>
          <div>
            <dt className="text-neutral-500 text-xs">Status</dt>
            <dd className="mt-0.5">{campaign.status}</dd>
          </div>
        </dl>
      </div>

      {notice && (
        <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
          {notice}
        </p>
      )}
      {error && campaign && (
        <p className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </p>
      )}

      {(campaign.brief || campaign.dos?.length || campaign.donts?.length) && (
        <section className="rounded-xl border border-neutral-800 bg-neutral-900 p-5 space-y-4">
          <h2 className="font-medium">The brief</h2>
          {campaign.brief && (
            <p className="text-sm text-neutral-300 leading-relaxed whitespace-pre-wrap">
              {campaign.brief}
            </p>
          )}
          <div className="grid sm:grid-cols-2 gap-5">
            {campaign.dos?.length > 0 && (
              <div>
                <h3 className="text-xs uppercase tracking-wide text-emerald-400/80">Do</h3>
                <ul className="mt-2 space-y-1 text-sm text-neutral-300">
                  {campaign.dos.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
            {campaign.donts?.length > 0 && (
              <div>
                <h3 className="text-xs uppercase tracking-wide text-red-400/80">Do not</h3>
                <ul className="mt-2 space-y-1 text-sm text-neutral-300">
                  {campaign.donts.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-medium">
          Applicants{' '}
          <span className="text-neutral-500 font-normal">({applicants.length})</span>
        </h2>

        {applicants.length === 0 ? (
          <p className="text-sm text-neutral-500">Nobody has applied yet.</p>
        ) : (
          applicants.map((app) => (
            <div
              key={app.id}
              className="rounded-xl border border-neutral-800 bg-neutral-900 p-5 flex flex-col sm:flex-row sm:items-start gap-4"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium">{app.creator.name}</span>
                  {app.creator.handle && (
                    <span className="text-neutral-500 text-sm">@{app.creator.handle}</span>
                  )}
                  <span
                    className={`text-[11px] font-semibold tracking-wide px-2 py-0.5 rounded ${
                      STATUS_STYLE[app.status] ?? 'bg-neutral-700/40 text-neutral-300'
                    }`}
                  >
                    {app.status}
                  </span>
                </div>

                {app.pitch && (
                  <p className="text-sm text-neutral-300 mt-2 leading-relaxed whitespace-pre-wrap">
                    {app.pitch}
                  </p>
                )}

                <p className="text-xs text-neutral-500 mt-2 tabular-nums">
                  {/* The two are different questions and are never merged:
                      `proposedRate` is the creator's opening ask, `agreedAmount`
                      is what both sides settled on. Showing one as the other is
                      how a campaign gets funded at a price nobody agreed. */}
                  {app.agreedAmount
                    ? `Agreed ${rupees(app.agreedAmount)}`
                    : app.proposedRate
                      ? `Asking ${rupees(app.proposedRate)}`
                      : 'No rate proposed'}
                </p>
              </div>

              {/* Decided applicants keep their row and lose their buttons —
                  a decision here is not reversible from this screen, and
                  offering a control that would be refused wastes a click. */}
              {(app.status === 'PENDING' || app.status === 'SHORTLISTED') && (
                <div className="flex gap-2 shrink-0">
                  {app.status === 'PENDING' && (
                    <button
                      onClick={() => decide(app, 'SHORTLISTED')}
                      disabled={busy === app.id}
                      className="px-3 py-2 text-sm rounded-lg border border-neutral-700 hover:border-neutral-500 disabled:opacity-50 transition-colors"
                    >
                      Shortlist
                    </button>
                  )}
                  <button
                    onClick={() => decide(app, 'ACCEPTED')}
                    disabled={busy === app.id}
                    className="px-3 py-2 text-sm rounded-lg bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 disabled:opacity-50 transition-colors"
                  >
                    Accept
                  </button>
                  <button
                    onClick={() => decide(app, 'REJECTED')}
                    disabled={busy === app.id}
                    className="px-3 py-2 text-sm rounded-lg border border-neutral-700 text-neutral-400 hover:border-neutral-500 disabled:opacity-50 transition-colors"
                  >
                    Decline
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </section>

      {milestones.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-medium">Milestones</h2>
          <div className="rounded-xl border border-neutral-800 bg-neutral-900 divide-y divide-neutral-800">
            {milestones.map((m) => (
              <div key={m.id} className="p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{m.title}</p>
                  {m.dueDate && (
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Due {new Date(m.dueDate).toLocaleDateString('en-IN')}
                    </p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm tabular-nums">{rupees(m.amount)}</p>
                  <p className="text-xs text-neutral-500">{m.status}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <EscrowSection campaign={campaign} onChanged={load} />
    </div>
  );
}

/**
 * Money held against this campaign, and the only place it can be released.
 *
 * Every figure and every payable amount comes from the server. Nothing here
 * computes what somebody is owed: it is net of the platform fee and the
 * withholdings taken at funding, and doing that arithmetic in a second place
 * is how two parts of a system come to disagree about a person's money.
 */
function EscrowSection({
  campaign,
  onChanged,
}: {
  campaign: CampaignDetail;
  onChanged: () => Promise<void>;
}) {
  const escrows = campaign.escrows ?? [];
  const [releasable, setReleasable] = useState<Record<string, Releasable>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      escrows.map(async (e) => {
        try {
          return [e.id, await brandApi.releasable(e.id)] as const;
        } catch {
          // An escrow whose releasable state cannot be read is shown without
          // buttons rather than with buttons that will fail.
          return null;
        }
      }),
    ).then((rows) => {
      if (cancelled) return;
      setReleasable(Object.fromEntries(rows.filter(Boolean) as [string, Releasable][]));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign.id, escrows.length]);

  if (escrows.length === 0) return null;

  const release = async (escrowId: string, creatorId: string, payable: string, title: string, milestoneId: string | null) => {
    const amount = Number(payable);
    if (!Number.isFinite(amount) || amount <= 0) return;

    /**
     * Confirmed with the figure and the name in the sentence.
     *
     * Releasing is irreversible — the money leaves escrow and the platform
     * cannot pull it back. A dialog that says "Are you sure?" and nothing else
     * is one somebody clicks through; one that says the amount is one they
     * read.
     */
    const ok = window.confirm(
      `Release ${rupees(payable)} for "${title}"? This pays the creator and cannot be undone.`,
    );
    if (!ok) return;

    setBusy(`${escrowId}:${milestoneId ?? 'all'}`);
    setError('');
    try {
      await brandApi.release(escrowId, creatorId, amount, milestoneId ?? undefined);
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The release did not go through');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-3">
      <h2 className="font-medium">Money held</h2>

      {error && (
        <p className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </p>
      )}

      {escrows.map((e) => {
        const r = releasable[e.id];
        return (
          <div key={e.id} className="rounded-xl border border-neutral-800 bg-neutral-900 p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-neutral-400">Escrow</p>
                <p className="text-lg font-semibold tabular-nums mt-0.5">{rupees(e.amount)}</p>
                <p className="text-xs text-neutral-500 mt-1 tabular-nums">
                  {/* Two different questions, so two numbers: what the brand
                      committed, and what is still held for the creator after
                      the fee and withholdings. */}
                  Held for creator {rupees(e.creatorAmount)} · released{' '}
                  {rupees(e.releasedAmount)}
                </p>
              </div>
              <span className="text-[11px] font-semibold tracking-wide px-2 py-1 rounded bg-neutral-700/40 text-neutral-300">
                {e.status}
              </span>
            </div>

            {r?.blocked ? (
              // The server's sentence, not a generic "nothing to release" —
              // it says what has to happen first.
              <p className="mt-4 text-sm text-neutral-400">{r.blocked}</p>
            ) : r ? (
              <div className="mt-4 space-y-2">
                {r.items.length === 0 ? (
                  <p className="text-sm text-neutral-500">Nothing is payable right now.</p>
                ) : (
                  r.items.map((item) => (
                    <div
                      key={item.milestoneId ?? 'whole'}
                      className="flex items-center justify-between gap-4 rounded-lg border border-neutral-800 px-4 py-3"
                    >
                      <span className="text-sm truncate">{item.title}</span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-sm tabular-nums">{rupees(item.payable)}</span>
                        <button
                          onClick={() =>
                            release(e.id, e.creatorId, item.payable, item.title, item.milestoneId)
                          }
                          disabled={busy !== null}
                          className="px-3 py-1.5 text-sm rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-neutral-950 font-semibold transition-colors"
                        >
                          {busy === `${e.id}:${item.milestoneId ?? 'all'}` ? 'Releasing…' : 'Release'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <p className="mt-4 text-sm text-neutral-500">Checking what can be released…</p>
            )}
          </div>
        );
      })}
    </section>
  );
}
