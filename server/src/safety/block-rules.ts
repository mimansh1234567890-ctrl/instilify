import { EscrowStatus } from '@prisma/client';

/**
 * What a block is allowed to do, and what it must never do.
 *
 * ── Why blocking is not simply "stop the messages" ─────────────────────
 *
 * On most platforms a block is free: you stop hearing from somebody and
 * nothing else changes. Here the two people may have money between them.
 * A creator who has delivered and is waiting on a release, or a brand whose
 * ₹1,50,000 is sitting in escrow, cannot be cut off from the only channel
 * where the work is discussed — that is not safety, it is a way to strand
 * somebody's money and then refuse to talk about it.
 *
 * So a block is refused while an escrow between the two of them still holds
 * funds, and the refusal points at the thing that does work in that
 * situation: a dispute, which staff decide and which can actually move the
 * money. Once the deal is settled the block goes through like any other.
 *
 * That leaves a real gap on purpose: somebody being harassed by a
 * counterparty mid-deal cannot block them. Reporting is what covers it —
 * `AbuseReport` needs no relationship at all and reaches staff who can
 * suspend an account. Blocking is a preference; reporting is the escalation.
 */

/** Escrow states in which money is still held between the two parties. */
export const ESCROW_HOLDS_MONEY: readonly EscrowStatus[] = [
  EscrowStatus.FUNDED,
  EscrowStatus.PARTIAL_RELEASE,
];

export type BlockRefusal = { allowed: false; reason: string };
export type BlockAllowed = { allowed: true };

/**
 * Whether one person may block another.
 *
 * `liveEscrows` is how many escrows between them are still holding money.
 * Counted by the caller so this stays a pure decision, testable without a
 * database.
 */
export function mayBlock(
  blockerId: string,
  blockedId: string,
  liveEscrows: number,
): BlockAllowed | BlockRefusal {
  if (blockerId === blockedId) {
    return { allowed: false, reason: 'You cannot block yourself.' };
  }
  if (liveEscrows > 0) {
    return {
      allowed: false,
      reason:
        liveEscrows === 1
          ? 'You have an escrow with this person that is still holding money. Blocking them would cut off the only place that deal is discussed. Settle or dispute it first.'
          : `You have ${liveEscrows} escrows with this person still holding money. Blocking them would cut off the only place those deals are discussed. Settle or dispute them first.`,
    };
  }
  return { allowed: true };
}

/**
 * Whether a message may pass between two people.
 *
 * Either direction of block stops it. A block is one person's decision about
 * their own inbox and is deliberately not mirrored in the table — but it
 * would be a strange kind of block that let the blocked person keep writing,
 * so enforcement reads both rows.
 */
export function mayMessage(blockExists: boolean): boolean {
  return !blockExists;
}

/**
 * Whether a report may be filed.
 *
 * A second open report by the same person about the same person is refused.
 * The first is still in the queue and staff read it as one case; filing again
 * does not raise its priority, it only makes the queue longer. Once the first
 * is resolved a new one is allowed, because the person may have done something
 * new — which is also why `AbuseReport` has no unique key. A repeat offender's
 * history is the whole point.
 */
export function mayReport(
  reporterId: string,
  subjectId: string,
  hasOpenReport: boolean,
): BlockAllowed | BlockRefusal {
  if (reporterId === subjectId) {
    return { allowed: false, reason: 'You cannot report yourself.' };
  }
  if (hasOpenReport) {
    return {
      allowed: false,
      reason:
        'You already have a report about this person waiting to be reviewed. Staff will look at it — filing again does not move it up the queue.',
    };
  }
  return { allowed: true };
}

/**
 * How urgently staff should look at a report.
 *
 * Not a score and not sortable arithmetic — three named bands, because the
 * only decision it feeds is which end of the queue somebody starts at.
 *
 * Harassment is first because the harm continues while it waits. Off-platform
 * payment is next because every hour it stands is another chance for someone
 * to be paid outside escrow and lose the protection they signed up for. The
 * rest is ordinary queue.
 */
export type Urgency = 'urgent' | 'elevated' | 'normal';

export function urgencyOf(reason: string, priorUpheldReports: number): Urgency {
  if (reason === 'HARASSMENT') return 'urgent';
  // A person already found against once is not starting from zero.
  if (priorUpheldReports > 0) return 'urgent';
  if (reason === 'OFF_PLATFORM_PAYMENT' || reason === 'SCAM' || reason === 'IMPERSONATION') {
    return 'elevated';
  }
  return 'normal';
}
