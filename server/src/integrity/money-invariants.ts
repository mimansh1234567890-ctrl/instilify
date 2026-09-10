import { LedgerAccountType, LedgerDirection } from '@prisma/client';

/**
 * What the books must be true of, beyond balancing.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * `LedgerService.reconcile()` sums every entry across every account and checks
 * the total is zero. That is a real invariant and it stays. But `post()`
 * *refuses* an unbalanced posting before it is written, so the global sum is
 * zero by construction: reconcile can only ever detect entries written outside
 * `post()`, and nothing in this codebase writes any. It is green for reasons
 * that have nothing to do with whether the money is right.
 *
 * ── Why the first version of this file was wrong ───────────────────────
 *
 * It derived what an escrow *should* still hold from `escrow.releasedAmount` —
 * a convenience column written by one code path out of several. Dispute awards
 * move money out of ESCROW_HELD without touching it, so a dispute resolved
 * correctly in a creator's favour came back CRITICAL. A detector that cries
 * wolf on healthy outcomes gets switched off, which makes it worse than none.
 *
 * The rule that replaced it:
 *
 *   **Never derive expected money from a convenience field when the ledger
 *   already records the authoritative movement.**
 *
 * So every expected balance below is computed from postings, classified by the
 * idempotency keys the application itself writes. `releasedAmount` is still
 * checked — but as a *claim to be verified against the ledger*, not as the
 * source of truth it never was.
 *
 * This is a detector. It reads, it reports, and it never writes.
 */

export type Severity = 'CRITICAL' | 'WARNING';

/**
 * Every rule the detector can report, and how loudly.
 *
 * A named list rather than eighteen strings scattered through
 * `integrity.service.ts`, because this is published now: the reconciliation
 * endpoint says how many invariants were checked and names them, and a claim
 * like that has to be derived from the thing it describes rather than typed
 * alongside it and left to drift.
 *
 * No prose here on purpose. What each one means is already written where it is
 * checked, and a second explanation beside the list is a second thing to keep
 * true. The name is the handle; the code is the definition.
 */
export const INVARIANTS = {
  'account-non-negative': 'CRITICAL',
  'closed-escrow-has-refund': 'CRITICAL',
  'escrow-credit-unattributable': 'CRITICAL',
  'escrow-credit-wrong-creator': 'CRITICAL',
  'escrow-held-exceeds-funding': 'CRITICAL',
  'escrow-held-negative': 'CRITICAL',
  'escrow-movement-unclassified': 'CRITICAL',
  'global-double-entry': 'CRITICAL',
  'platform-fee-missing': 'CRITICAL',
  'platform-fee-negative': 'CRITICAL',
  'platform-fee-overcharged': 'CRITICAL',
  'platform-fee-unearned': 'CRITICAL',
  'released-amount-matches-ledger': 'CRITICAL',
  'tds-under-threshold': 'WARNING',
  'terminal-escrow-empty': 'CRITICAL',
  'wallet-cache-drift': 'WARNING',
  'withdrawal-reservation': 'CRITICAL',
  'withdrawal-reservation-release': 'CRITICAL',
} as const;

export type InvariantName = keyof typeof INVARIANTS;


export type Violation = {
  /** Which rule was broken. Stable, so an operator can search for it. */
  invariant: string;
  severity: Severity;
  /** What the problem is attached to — an escrow, a wallet, an account. */
  resourceType: string;
  resourceId: string;
  /** Minor units, as strings: these cross a JSON boundary. */
  expected: string;
  actual: string;
  detail: string;
};

/**
 * Accounts that may never go negative, and why.
 *
 * `ESCROW_HELD` negative means the platform has paid out or refunded more than
 * was ever funded. `USER_AVAILABLE` negative means a creator spent money they
 * did not have. `PLATFORM_FEE` negative means fee revenue was reversed past
 * zero.
 *
 * `PLATFORM_CASH` is deliberately **not** here. It is the platform's float and
 * legitimately swings negative in the middle of a settlement cycle — money is
 * credited to it when a payout is reserved and debited when a refund settles,
 * and the order those arrive in is the provider's business, not ours. Asserting
 * non-negativity on it would produce noise, which is how a detector gets
 * ignored.
 */
export const NON_NEGATIVE_ACCOUNTS: LedgerAccountType[] = [
  LedgerAccountType.ESCROW_HELD,
  LedgerAccountType.USER_AVAILABLE,
  LedgerAccountType.USER_PENDING,
  LedgerAccountType.PLATFORM_FEE,
];

/**
 * The kinds of money movement an escrow can experience.
 *
 * Derived from the idempotency keys the application writes, which are the only
 * durable record of *why* a posting happened. Reading the reason off the key is
 * not elegant, but the alternative is a `kind` column that a future writer can
 * forget to set — and a classification that silently defaults is worse than one
 * that visibly refuses.
 */
export type MovementKind =
  | 'funding'
  | 'release'
  | 'completion-fee'
  | 'gst-accrual'
  | 'tds-withheld'
  | 'cancellation-fee'
  | 'dispute-award'
  | 'refund'
  | 'unclassified';

/** Where each movement is written. Kept next to the classifier on purpose. */
export const MOVEMENT_SOURCES: Record<Exclude<MovementKind, 'unclassified'>, string> = {
  funding: 'webhooks.service.ts — payment.succeeded',
  release: 'wallet.service.ts — releaseEscrow',
  'completion-fee': 'wallet.service.ts — releaseEscrow, final milestone',
  'gst-accrual':
    'wallet.service.ts — releaseEscrow, final milestone; cancellations.service.ts — accept',
  'tds-withheld':
    'wallet.service.ts — releaseEscrow, final milestone; cancellations.service.ts — accept; disputes.service.ts — resolve',
  'cancellation-fee': 'cancellations.service.ts — accept',
  'dispute-award': 'disputes.service.ts — resolve',
  refund: 'webhooks.service.ts — refund.succeeded',
};

/**
 * What kind of movement a posting is.
 *
 * `unclassified` is not a failure mode to be swallowed — it is reported, because
 * a posting nobody can explain is exactly the thing this file exists to surface.
 */
export function classify(
  idempotencyKey: string,
  refType: string | null,
  /** Signed: positive puts money into escrow, negative takes it out. */
  delta: bigint,
): MovementKind {
  if (refType === 'refund') return 'refund';
  if (idempotencyKey.startsWith('escrow-release:')) return 'release';
  if (idempotencyKey.startsWith('escrow-fee:')) return 'completion-fee';
  /**
   * The two tax withholdings leave ESCROW_HELD alongside the fee and are
   * classified separately from it.
   *
   * Folding them into `completion-fee` would make the fee invariant compare a
   * combined figure against `escrow.platformFee` and report every taxed escrow
   * as overcharged. They are different money owed to different people, and the
   * checker has to be able to say which.
   */
  if (idempotencyKey.startsWith('escrow-gst:')) return 'gst-accrual';
  if (idempotencyKey.startsWith('escrow-tds:')) return 'tds-withheld';
  /**
   * A cancellation withholds the same two taxes, in proportion to the work
   * that was paid for, and they are the same kind of money as the ones above.
   *
   * Classified as `gst-accrual` and `tds-withheld` rather than as new kinds so
   * the over-withholding invariant covers both paths with one rule: whatever
   * left ESCROW_HELD as tax, by whichever route, can never exceed what the
   * escrow withheld at funding. Checked before `deal-cancel:` only for
   * readability -- the prefixes are disjoint, since `deal-cancel-gst:` does
   * not start with `deal-cancel:`.
   */
  if (idempotencyKey.startsWith('deal-cancel-gst:')) return 'gst-accrual';
  if (idempotencyKey.startsWith('deal-cancel-tds:')) return 'tds-withheld';
  if (idempotencyKey.startsWith('deal-cancel:')) return 'cancellation-fee';
  /**
   * A dispute deducts TDS from the creator's award, because that deduction is
   * not the platform's to waive along with its fee. Same kind of money as
   * every other s.194-O withholding, so the same classification and the same
   * ceiling: it can never exceed what the escrow withheld at funding.
   */
  if (idempotencyKey.startsWith('dispute-tds:')) return 'tds-withheld';
  if (idempotencyKey.startsWith('dispute-award:')) return 'dispute-award';
  /**
   * Funding is the only ESCROW_HELD **credit**, and its key is the provider's
   * event id, which has no prefix we control — so it is recognised by shape
   * rather than by name.
   *
   * The direction matters. Without it, any debit carrying `refType: 'escrow'`
   * and an unrecognised key was silently filed as funding, which is precisely
   * the posting most worth noticing: money leaving an escrow for a reason
   * nothing in this system can name.
   */
  if (refType === 'escrow' && delta > 0n) return 'funding';
  return 'unclassified';
}

/**
 * Escrow states in which no money may remain.
 *
 * `CANCELLED` is deliberately absent. A cancelled deal holds the brand's money
 * until the provider confirms the refund, which is a real and legitimate window
 * — what matters there is whether a refund exists and is progressing, and that
 * is a separate invariant. Conflating them would either cry wolf on every
 * in-flight refund or stay silent on a refund that never happened.
 *
 * `DISPUTED` is absent for the same reason: since dispute resolution stopped
 * writing REFUNDED on provider acceptance, a disputed escrow legitimately holds
 * money until `refund.succeeded` settles it.
 */
export const MUST_BE_EMPTY: string[] = ['RELEASED', 'REFUNDED'];

/** Formats a violation's numbers consistently. Minor units, never floats. */
export function violation(
  invariant: string,
  severity: Severity,
  resourceType: string,
  resourceId: string,
  expected: bigint,
  actual: bigint,
  detail: string,
): Violation {
  return {
    invariant,
    severity,
    resourceType,
    resourceId,
    expected: expected.toString(),
    actual: actual.toString(),
    detail,
  };
}

/** Signed contribution of an entry to its account's balance. */
export function signed(direction: LedgerDirection, amount: bigint): bigint {
  return direction === LedgerDirection.CREDIT ? amount : -amount;
}
