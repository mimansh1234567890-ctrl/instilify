/**
 * What the scheduler is allowed to do.
 *
 * A typed registry rather than a switch over arbitrary strings: `kind` is a
 * column, so anything could end up in it, and a worker that crashes on an
 * unrecognised value takes every other task down with it. Every kind here has a
 * declared payload shape that is checked before the handler runs, so a
 * malformed row fails deterministically — DEAD, visible, once — instead of
 * looping forever.
 *
 * The handlers themselves are orchestration only. They call existing domain
 * services; none of them reimplements an expiry rule, a state transition, an
 * escrow calculation or a payout decision. The scheduler decides *when*
 * something should be looked at. It never decides *what the domain rule is*.
 */

export const TASK_KINDS = [
  'offer-expiry',
  'invitation-expiry',
  'milestone-due-soon',
  'milestone-overdue',
  'review-nudge',
  'contract-expiry',
  'escrow-ageing',
  'payout-reconciliation',
  'licence-expiry',
  'content-outcome-t7',
  'content-outcome-t30',
  'audience-sync',
  /* Building a person's data export. Queued by the request, not by a timer —
     the queue is used here for durability and retry, not for scheduling. */
  'data-export',
  /**
   * The nightly jobs.
   *
   * There is no cron here and no recurring-task table — every other kind is
   * scheduled by a domain event and runs once. The daily kinds are different, so
   * they carry **the day as their payload id** (`{ id: '2026-09-09' }`), which
   * satisfies `parsePayload`, gives a natural idempotency key, and lets each
   * handler enqueue tomorrow's run as it finishes. That is what keeps them
   * recurring without a scheduler the deployment does not have.
   *
   * Before this, `campaign-metrics-daily` took no id at all — so a correctly
   * formed task was rejected by `parsePayload` and marked permanently DEAD
   * before its handler ever ran, and nothing enqueued it in the first place.
   */
  'campaign-metrics-daily',
  'subscription-reconcile',
  'saved-report-digest',
  'magic-link-purge',
  /**
   * Two more nightly jobs that had the same defect as `campaign-metrics-daily`
   * before it: the domain method existed, its own comment said "Run on a
   * schedule", and no schedule existed.
   *
   * `commission-maturity` is the one that cost money. A `CommissionAccrual`
   * becomes payable by the passage of time, not by an event anyone sends —
   * `AffiliateService.confirmMatured` moves PENDING past its hold to CONFIRMED.
   * Nothing called it, so every accrual stayed PENDING for ever and no
   * affiliate commission ever became withdrawable.
   *
   * `ad-permission-expiry` is hygiene rather than money: `effectiveStatus`
   * already reads a stale row correctly, so nothing was *wrong* — but the
   * stored authorisation code outlived the permission it belonged to, which is
   * a credential kept past its purpose.
   */
  'commission-maturity',
  'ad-permission-expiry',
  /**
   * The books, checked whether or not anybody is looking.
   *
   * `IntegrityService.check()` tests 18 money invariants — the ledger
   * balancing globally, no account going negative, what left an escrow
   * reaching the creator it was held for, the wallet cache agreeing with the
   * ledger, withdrawal reservations, the platform's fee, the tax actually
   * withheld. It is the best thing in this codebase and **the only caller was a
   * staff route**, so nothing watched the money unless a person opened a page.
   *
   * A detector that runs when somebody remembers is not a detector.
   */
  'integrity-sweep',
  /**
   * Forgets refunds parked against an order that never arrived.
   *
   * `CommercePendingRefund` exists so a refund that overtook its own order is
   * applied when the order lands. Most rows are never read — a refund on an
   * order carrying no code of ours looks the same from there — so without this
   * the table only grows.
   */
  'commerce-refund-purge',
] as const;

/** The nightly kinds, for the bootstrap that seeds them. */
export const DAILY_KINDS = [
  'campaign-metrics-daily',
  'subscription-reconcile',
  'saved-report-digest',
  'magic-link-purge',
  'commission-maturity',
  'ad-permission-expiry',
  'integrity-sweep',
  'commerce-refund-purge',
] as const satisfies readonly TaskKind[];

export type TaskKind = (typeof TASK_KINDS)[number];

export function isTaskKind(value: string): value is TaskKind {
  return (TASK_KINDS as readonly string[]).includes(value);
}

/** Every payload is one id. Kept uniform so validation is one function. */
export type TaskPayload = { id: string };

/**
 * Checked before the handler is called.
 *
 * A payload that fails this can never succeed, so it is a permanent failure
 * rather than something to retry — which is the distinction that keeps the DEAD
 * queue meaningful.
 */
export function parsePayload(payload: unknown): TaskPayload | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const id = (payload as { id?: unknown }).id;
  if (typeof id !== 'string' || id.length === 0) return null;
  return { id };
}

/** The keys. Derived from the subject so the same fact schedules one task. */
export const key = {
  offerExpiry: (offerId: string) => `offer-expiry:${offerId}`,
  invitationExpiry: (applicationId: string) => `invitation-expiry:${applicationId}`,
  milestoneDueSoon: (milestoneId: string) => `milestone-due-soon:${milestoneId}`,
  milestoneOverdue: (milestoneId: string) => `milestone-overdue:${milestoneId}`,
  reviewNudge: (milestoneId: string, day: string) => `review-nudge:${milestoneId}:${day}`,
  contractExpiry: (contractId: string) => `contract-expiry:${contractId}`,
  escrowAgeing: (escrowId: string, day: string) => `escrow-ageing:${escrowId}:${day}`,
  payoutReconciliation: (withdrawalId: string) => `payout-reconciliation:${withdrawalId}`,
  licenceExpiry: (licenceId: string) => `licence-expiry:${licenceId}`,
  /** One run per kind per day. Re-enqueueing the same day is a no-op. */
  daily: (kind: string, day: string) => `${kind}:${day}`,
  /**
   * Keyed on the publication, not the content.
   *
   * Two posts of the same content made a week apart have different T+7 dates,
   * so a content-keyed task would schedule one reminder for both and silently
   * drop the second.
   */
  outcomeT7: (publicationId: string) => `content-outcome:t7:${publicationId}`,
  outcomeT30: (publicationId: string) => `content-outcome:t30:${publicationId}`,
  audienceSync: (socialAccountId: string) => `audience-sync:${socialAccountId}`,
};

/** Reminder thresholds, named rather than scattered as magic numbers. */
export const THRESHOLDS = {
  /** How long before a deadline the creator is reminded. */
  dueSoonHours: 48,
  /** How long submitted work may sit before the brand is nudged. */
  reviewNudgeHours: 72,
  /** How long money may sit funded and untouched before operations looks. */
  escrowAgeingDays: 14,
  /** How long a payout may stay PENDING before it needs a human. */
  payoutStuckHours: 48,
  /**
   * When a post is asked about.
   *
   * Seven days catches the bulk of short-form reach; thirty catches the tail
   * and whatever a brand actually bought. Two observations, because one number
   * cannot show whether something kept working.
   */
  outcomeWindowDays: { t7: 7, t30: 30 },
};
