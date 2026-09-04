import { EscrowStatus } from '@prisma/client';

/**
 * Paying a commission that was earned.
 *
 * ── The gap this closes ────────────────────────────────────────────────
 *
 * `CommissionStatus.RELEASED` is documented on the enum as "included in a
 * release; the money moved through escrow", and until now **nothing anywhere
 * wrote it**. `confirmMatured` moved accruals from PENDING to CONFIRMED —
 * which the enum calls "payable" — and there they stopped, permanently. A
 * creator could watch a commission become payable and never be paid it.
 *
 * That is a worse defect than the missing platform fee this module was
 * previously flagged for. A fee is a decision; this was a dead end.
 *
 * ── Why settlement reads the escrow instead of moving money ────────────
 *
 * The money still moves the way it always has: the brand funds an escrow to
 * the creator and releases it, through `WalletService`. Nothing here touches
 * that, and nothing here writes a ledger row — this file decides only which
 * accruals a release that already happened is allowed to close, which is
 * affiliate bookkeeping.
 *
 * That is also what keeps the fee question answered without a second answer:
 * because the payout is an ordinary escrow, it already carries the platform
 * fee and the withholdings taken at funding. Affiliate needs no fee of its
 * own — it needed a way to be paid.
 */

/** Escrow states in which money has actually reached the creator. */
export const RELEASE_HAPPENED: readonly EscrowStatus[] = [
  EscrowStatus.PARTIAL_RELEASE,
  EscrowStatus.RELEASED,
];

export type Accrual = { id: string; commissionMinor: bigint };

export type SettlementInput = {
  /** Confirmed, unclawed accruals for this creator on this campaign. */
  accruals: Accrual[];
  /** Paise the escrow has actually released to the creator so far. */
  releasedMinor: bigint;
  /** Paise of commission this escrow has already settled. */
  alreadySettledMinor: bigint;
};

export type Settlement = {
  /** Accruals this release can close, oldest first. */
  settle: string[];
  settledMinor: bigint;
  /** Commission still owed after this, because the release did not cover it. */
  remainingMinor: bigint;
  /** Said out loud when the release covers only part of what is owed. */
  note: string | null;
};

export class NothingToSettle extends Error {}

/**
 * Which accruals a release can close.
 *
 * ── Whole accruals only ────────────────────────────────────────────────
 *
 * A commission is one sale. Half-closing one would leave a row whose
 * `commissionMinor` no longer matches what was paid against it, and the next
 * clawback would have to reason about a partial reversal of a partial
 * payment. So an accrual is settled or it is not, and a release that cannot
 * cover the next one stops there and says how much is still owed.
 *
 * ── Oldest first ───────────────────────────────────────────────────────
 *
 * Not largest first, which would clear more of the balance per release and
 * leave the oldest sale unpaid indefinitely. A creator waiting since March
 * should be paid before one waiting since last week.
 */
export function planSettlement(input: SettlementInput): Settlement {
  const { accruals, releasedMinor, alreadySettledMinor } = input;

  if (accruals.length === 0) {
    throw new NothingToSettle('There are no confirmed commissions to settle.');
  }

  /**
   * Headroom is what the escrow released minus what it has already closed.
   *
   * Reading it as the full released amount would let one escrow settle the
   * same commissions twice — two calls, two sets of accruals marked paid, one
   * payment. `alreadySettledMinor` is what makes this idempotent.
   */
  const headroom = releasedMinor - alreadySettledMinor;
  if (headroom <= 0n) {
    throw new NothingToSettle(
      alreadySettledMinor > 0n
        ? 'Everything this release covers has already been settled.'
        : 'Nothing has been released from this escrow yet.',
    );
  }

  const settle: string[] = [];
  let settled = 0n;
  let left = headroom;

  for (const a of accruals) {
    if (a.commissionMinor > left) break;
    settle.push(a.id);
    settled += a.commissionMinor;
    left -= a.commissionMinor;
  }

  const owed = accruals.reduce((sum, a) => sum + a.commissionMinor, 0n);
  const remaining = owed - settled;

  if (settle.length === 0) {
    throw new NothingToSettle(
      'The amount released is smaller than the next commission owed, so nothing can be closed yet.',
    );
  }

  return {
    settle,
    settledMinor: settled,
    remainingMinor: remaining,
    note:
      remaining > 0n
        ? `${settle.length} of ${accruals.length} commissions settled. The rest need another release.`
        : null,
  };
}

/**
 * Whether this escrow may settle this creator's commissions at all.
 *
 * Every condition is about the escrow being a real payment to the right
 * person. The check that the release *happened* is the one that matters: an
 * escrow sitting at FUNDED has money in it and the creator has not been paid,
 * and closing commissions against it would record a payment nobody made.
 */
export function maySettle(
  escrow: { brandId: string; creatorId: string; status: EscrowStatus } | null,
  callerId: string,
  creatorId: string,
): { ok: true } | { ok: false; reason: string } {
  // Same answer for somebody else's escrow as for one that does not exist.
  if (!escrow || escrow.brandId !== callerId) {
    return { ok: false, reason: 'Escrow not found' };
  }
  if (escrow.creatorId !== creatorId) {
    return {
      ok: false,
      reason: 'That escrow pays a different creator than the commissions you are settling.',
    };
  }
  if (!RELEASE_HAPPENED.includes(escrow.status)) {
    return {
      ok: false,
      reason:
        escrow.status === EscrowStatus.FUNDED
          ? 'That escrow still holds its money. Release it to the creator first.'
          : `That escrow is ${escrow.status.toLowerCase().replace(/_/g, ' ')} and has paid nobody.`,
    };
  }
  return { ok: true };
}
