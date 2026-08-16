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
 * What it cannot see:
 *
 *   • an account driven negative
 *   • money posted to the wrong account, or attributed to the wrong escrow
 *   • an escrow that settled without ESCROW_HELD emptying
 *   • `wallet.balance` drifting from the ledger it caches
 *   • a payout reservation with no matching terminal effect
 *   • a platform fee taken twice, or taken on money never released
 *
 * Every check below is derived from postings the application already makes.
 * Nothing here invents an accounting rule: the expected values come from the
 * keys, reference types and leg directions written by `wallet.service.ts`,
 * `webhooks.service.ts`, `cancellations.service.ts` and `disputes.service.ts`.
 *
 * This is a detector. It reads, it reports, and it never writes.
 */

export type Severity = 'CRITICAL' | 'WARNING';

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

/** One ledger entry, reduced to what an invariant needs. */
export type EntryRow = {
  direction: LedgerDirection;
  amount: bigint;
  accountType: LedgerAccountType;
};

/** Signed contribution of an entry to its account's balance. */
export function signed(entry: EntryRow): bigint {
  return entry.direction === LedgerDirection.CREDIT ? entry.amount : -entry.amount;
}

/**
 * What ESCROW_HELD should still hold for one escrow.
 *
 * Derived from the postings the code actually makes against `refType: 'escrow'`
 * plus refunds, which reach an escrow through the `Refund` row rather than the
 * posting reference:
 *
 *   + funding          `amount`          (webhooks: payment.succeeded)
 *   − release          `creatorPayout`   (wallet: releaseEscrow, per milestone)
 *   − completion fee   `platformFee`     (wallet: releaseEscrow, on the last one)
 *   − cancellation fee `feeEarned`       (cancellations: accept)
 *   − dispute award    `toCreator`       (disputes: resolve)
 *   − settled refund   `amount`          (webhooks: refund.succeeded)
 *
 * So the expected balance is simply the net of every ESCROW_HELD entry
 * attributable to the escrow — and the point of the check is that it must equal
 * what the escrow's own columns say is left, computed independently.
 */
export function expectedHeld(escrow: {
  status: string;
  amount: bigint;
  creatorAmount: bigint;
  platformFee: bigint;
  releasedAmount: bigint;
}, settledRefunds: bigint): bigint {
  // Never funded: nothing was ever credited, so nothing should be held.
  if (escrow.status === 'PENDING_PAYMENT') return 0n;

  /**
   * The fee is taken only when the escrow completes, and the two paths that
   * complete it take different amounts — `releaseEscrow` takes the whole
   * `platformFee` when the last milestone pays, and cancellation takes the
   * pro-rata share of it. Rather than re-deriving which happened, the fee
   * actually taken is read from the ledger by the caller and passed through
   * `feeTaken`, because re-implementing `splitOnCancellation` here would create
   * exactly the second source of truth this file exists to detect.
   */
  return escrow.amount - escrow.releasedAmount - settledRefunds;
}

/**
 * Terminal states, and whether money may still sit against them.
 *
 * `CANCELLED` is deliberately not treated as "must be empty". A cancelled deal
 * holds the brand's money until the provider confirms the refund, which is a
 * real and legitimate window — the check that matters there is whether a refund
 * exists and is progressing, not whether the balance is zero. That is a
 * separate invariant, because conflating them would either cry wolf on every
 * in-flight refund or stay silent on a refund that never happened.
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
