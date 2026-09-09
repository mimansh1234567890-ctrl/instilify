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
  /* Yesterday's numbers for every campaign that could have moved. */
  'campaign-metrics-daily',
] as const;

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
