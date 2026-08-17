/**
 * What is happening to this deal, and to the money in it.
 *
 * ── The gap this file is built around ──────────────────────────────────
 *
 * Two different records answer two different halves of the question, and only
 * one of them is visible to the people whose money it is.
 *
 * `DealCancellation` says what the two parties agreed: who proposed ending the
 * deal, who accepted, and what split they settled on. `GET
 * /escrows/:escrowId/cancellations` returns it, party-scoped.
 *
 * `Refund` says what actually happened to the money — REQUESTED, PROCESSING,
 * UNKNOWN, SUCCEEDED, FAILED. It is read by exactly four services: the webhook
 * that settles it, the operations console, the refund state machine itself, and
 * the integrity detector. **No party-facing endpoint exposes it.** A brand
 * waiting for their money back cannot ask the API where it is.
 *
 * What a party *can* see is the escrow, and `refundedAt` on it — written only
 * by `refund.succeeded`, in the same transaction as the ledger posting. So the
 * platform can honestly tell a party one bit: settled, or not settled yet.
 *
 * It cannot tell them whether an unsettled refund is progressing normally, has
 * been definitively refused, or has timed out into UNKNOWN. Those are different
 * situations with different consequences, and the difference is invisible here.
 *
 * ── The rule ───────────────────────────────────────────────────────────
 *
 * Every function below returns something that is true given only what a party
 * can see. Where the answer is unknown it says so in words, and it never says
 * anything that would let a reader conclude money is on its way when the
 * platform does not know that. "Accepted" is a fact about an agreement; it is
 * not a fact about a payment, and this file never lets one imply the other.
 */

export type CancellationStatus = 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';

export type Cancellation = {
  id: string;
  status: CancellationStatus;
  reason: string;
  initiatedById: string;
  acceptedById: string | null;
  acceptedAt: string | null;
  proposedRefund: string | number;
  proposedRelease: string | number;
  createdAt: string;
};

/**
 * The refund, as a party is allowed to see it.
 *
 * A server-side projection, not the row: `providerRef`, `idempotencyKey` and
 * `failureReason` are deliberately absent — the last of those carries the
 * provider's own error text, written for an operator.
 */
export type RefundView = {
  id: string;
  status: 'REQUESTED' | 'PROCESSING' | 'UNKNOWN' | 'SUCCEEDED' | 'FAILED';
  amount: string | number;
  currency: string;
  requestedAt: string;
  attemptedAt: string | null;
  settledAt: string | null;
};

export type EscrowMoney = {
  status: string;
  amount: string | number;
  releasedAmount: string | number;
  refundedAt: string | null;
};

/** Paise from an API that may send BigInt as a string. */
export const paise = (v: string | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);

// ── The deal's own state ─────────────────────────────────────────────

export type DealState =
  | 'no-cancellation'
  | 'awaiting-other-party'
  | 'awaiting-you'
  | 'rejected'
  | 'withdrawn'
  | 'agreed';

/**
 * Whose move it is.
 *
 * A proposal sitting unanswered means something different depending on which
 * side you are: one party is waiting, the other owes an answer. Getting this
 * backwards would tell someone their deal is stuck when it is stuck on them.
 */
export function dealState(latest: Cancellation | null, viewerId: string): DealState {
  if (!latest) return 'no-cancellation';
  switch (latest.status) {
    case 'ACCEPTED':
      return 'agreed';
    case 'REJECTED':
      return 'rejected';
    case 'WITHDRAWN':
      return 'withdrawn';
    case 'PROPOSED':
      return latest.initiatedById === viewerId ? 'awaiting-other-party' : 'awaiting-you';
  }
}

// ── The money's own state ────────────────────────────────────────────

export type MoneyState =
  /** Nothing has been agreed, so nothing is moving. */
  | 'held'
  /** Agreed, and the refund has actually settled. */
  | 'returned'
  /** Recorded, but the provider has not been asked yet. */
  | 'requested'
  /** The provider has it. No confirmation yet. */
  | 'processing'
  /** The provider did not answer. Nobody knows whether it moved. */
  | 'unconfirmed'
  /** The provider refused it outright. */
  | 'refused'
  /** Agreed, and nothing was owed back. */
  | 'nothing-to-return';

/**
 * Where the money is, said only as far as the platform can see.
 *
 * `refundedAt` is the one honest signal available to a party: it is written by
 * the settlement webhook inside the same transaction as the ledger posting, so
 * it cannot be set unless the money moved. Its absence, though, means only
 * "not settled yet" — never "failed", and never "on its way".
 */
export function moneyState(
  escrow: EscrowMoney,
  latest: Cancellation | null,
  refund?: RefundView | null,
): MoneyState {
  if (!latest || latest.status !== 'ACCEPTED') return 'held';
  /**
   * `refundedAt` still wins.
   *
   * It is written by the settlement webhook inside the same transaction as the
   * ledger posting, so it cannot be set unless the money actually moved. The
   * refund's own status is read from a projection of a different row; where the
   * two could ever disagree, the one tied to the ledger is the one to believe.
   */
  if (escrow.refundedAt) return 'returned';
  if (paise(latest.proposedRefund) === 0) return 'nothing-to-return';

  switch (refund?.status) {
    case 'SUCCEEDED':
      // The projection says settled but the escrow does not. Report the weaker
      // of the two rather than the more flattering one.
      return 'processing';
    case 'FAILED':
      return 'refused';
    case 'UNKNOWN':
      return 'unconfirmed';
    case 'PROCESSING':
      return 'processing';
    case 'REQUESTED':
      return 'requested';
    default:
      // No projection — an older client, or a deal whose refund row predates
      // it. Falls back to the one honest bit: not settled yet.
      return 'processing';
  }
}

/**
 * The sentence a party reads about their money.
 *
 * `awaiting-provider` is the one that matters. It must not promise, must not
 * estimate, and must not imply failure — because the platform genuinely cannot
 * tell those apart from what a party can see. Saying so plainly is the only
 * truthful option, and it is better than a progress bar that means nothing.
 */
export function moneyHeadline(state: MoneyState): string {
  switch (state) {
    case 'held':
      return 'Still held in escrow';
    case 'returned':
      return 'Returned to the brand';
    case 'nothing-to-return':
      return 'Nothing was owed back';
    case 'requested':
    case 'processing':
      return 'Not back yet';
    case 'unconfirmed':
      return 'Not confirmed';
    case 'refused':
      return 'The provider refused it';
  }
}

export function moneyExplanation(state: MoneyState): string {
  switch (state) {
    case 'held':
      return 'Nothing has been agreed, so the money has not moved.';
    case 'returned':
      return 'The payment provider confirmed the refund and it was recorded against this deal.';
    case 'nothing-to-return':
      return 'The agreed split left nothing to refund — the creator kept what had already been released.';
    case 'requested':
      return 'The refund is recorded and about to be sent. Instilify marks money returned only when the payment provider confirms it. Nothing has left yet, and support can trace it if it stays here.';
    case 'processing':
      return 'The payment provider has the refund. Instilify marks money returned only when the payment provider confirms it, and that confirmation has not arrived yet. If it does not, support can trace it.';
    case 'unconfirmed':
      /**
       * The state that must not be softened.
       *
       * A timeout is not a failure and not a success. The provider may have
       * acted; nobody here knows. Saying so is worse reading than a progress
       * bar and is the only truthful option.
       */
      return 'The payment provider did not answer when we asked. They may or may not have processed it, and your money has not been marked as returned. Support can trace this with the provider.';
    case 'refused':
      return 'The payment provider rejected the refund request, so nothing was sent. The money is still held against this deal and support can look at why.';
  }
}

// ── The timeline ─────────────────────────────────────────────────────

export type Step = {
  key: string;
  label: string;
  state: 'done' | 'current' | 'pending' | 'stopped';
  at: string | null;
};

/**
 * The deal's story, with no step invented.
 *
 * A rejected or withdrawn proposal ends the story — it does not continue into a
 * refund that will never happen, and drawing greyed-out future steps after it
 * would suggest otherwise. The settlement step is only ever `current`, never
 * given a predicted completion, because nothing here knows when it will land.
 */
export function timeline(
  latest: Cancellation | null,
  escrow: EscrowMoney,
  refund?: RefundView | null,
): Step[] {
  if (!latest) return [];

  const proposed: Step = {
    key: 'proposed', label: 'Cancellation proposed', state: 'done', at: latest.createdAt,
  };

  if (latest.status === 'REJECTED') {
    return [proposed, { key: 'rejected', label: 'Declined — the deal continues', state: 'stopped', at: null }];
  }
  if (latest.status === 'WITHDRAWN') {
    return [proposed, { key: 'withdrawn', label: 'Withdrawn by whoever proposed it', state: 'stopped', at: null }];
  }
  if (latest.status === 'PROPOSED') {
    return [proposed, { key: 'answer', label: 'Waiting for the other side to answer', state: 'current', at: null }];
  }

  // ACCEPTED
  const steps: Step[] = [
    proposed,
    { key: 'accepted', label: 'Both sides agreed', state: 'done', at: latest.acceptedAt },
  ];

  if (paise(latest.proposedRefund) === 0) return steps;

  /**
   * The request step is only `done` once the provider was actually called.
   *
   * REQUESTED means the intent is recorded and nothing has left, which is a
   * different thing from having asked — and the difference is exactly what
   * `attemptedAt` records.
   */
  steps.push(
    refund && refund.status === 'REQUESTED'
      ? { key: 'requested', label: 'Refund recorded, not yet sent', state: 'current', at: refund.requestedAt }
      : { key: 'requested', label: 'Refund sent to the provider', state: 'done', at: refund?.attemptedAt ?? null },
  );

  if (refund?.status === 'REQUESTED') return steps;

  if (escrow.refundedAt) {
    steps.push({ key: 'settled', label: 'Refund confirmed by the provider', state: 'done', at: escrow.refundedAt });
  } else if (refund?.status === 'FAILED') {
    steps.push({ key: 'settled', label: 'The provider rejected it — nothing was sent', state: 'stopped', at: null });
  } else if (refund?.status === 'UNKNOWN') {
    steps.push({ key: 'settled', label: 'No answer from the provider', state: 'stopped', at: null });
  } else {
    steps.push({ key: 'settled', label: 'Waiting for the provider to confirm', state: 'current', at: null });
  }
  return steps;
}

// ── What, if anything, this person can do ────────────────────────────

export type Action = 'accept-or-reject' | 'withdraw' | 'none';

/**
 * Only the party who owes an answer is offered one.
 *
 * This decides what is *shown*; the server decides what is *allowed*, and it
 * checks ownership on every one of these routes. A hidden button has never
 * been an authorization control and is not treated as one here.
 */
export function availableAction(latest: Cancellation | null, viewerId: string): Action {
  if (!latest || latest.status !== 'PROPOSED') return 'none';
  return latest.initiatedById === viewerId ? 'withdraw' : 'accept-or-reject';
}

/** The split, as the two sides agreed it. Never recomputed on the client. */
export function agreedSplit(latest: Cancellation | null) {
  if (!latest) return null;
  return {
    toCreator: paise(latest.proposedRelease),
    toBrand: paise(latest.proposedRefund),
  };
}
