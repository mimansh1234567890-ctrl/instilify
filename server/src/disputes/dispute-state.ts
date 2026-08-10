import { DisputeStatus } from '@prisma/client';

/**
 * What may follow what, in one place — same reasoning as the contract state
 * machine: a lifecycle scattered as `if (status === …)` is one that gets
 * routed around, and the route around is always "just set the status".
 *
 * The shape here is deliberately narrow because money hangs off it. A dispute
 * holds an escrow shut, so every path out of it must end somewhere that either
 * releases that hold or explains why it never will.
 */
export const DISPUTE_TRANSITIONS: Record<DisputeStatus, DisputeStatus[]> = {
  // The filer may withdraw before anyone has looked at it. Nothing has moved
  // yet, so this is the one exit that needs no resolution text.
  [DisputeStatus.OPEN]: [DisputeStatus.UNDER_REVIEW, DisputeStatus.CLOSED],
  [DisputeStatus.UNDER_REVIEW]: [
    DisputeStatus.RESOLVED_BRAND,
    DisputeStatus.RESOLVED_CREATOR,
    DisputeStatus.ESCALATED,
  ],
  // Escalation is for cases the first reviewer would not decide. It can still
  // only end in a decision — there is no path back to UNDER_REVIEW, because
  // bouncing a dispute between queues is how one stays open forever with
  // someone's money inside it.
  [DisputeStatus.ESCALATED]: [DisputeStatus.RESOLVED_BRAND, DisputeStatus.RESOLVED_CREATOR],
  // A resolution decides the split; closing is the acknowledgement that the
  // money has moved. Kept separate so a resolution is never recorded as
  // settled before the escrow work has actually run.
  [DisputeStatus.RESOLVED_BRAND]: [DisputeStatus.CLOSED],
  [DisputeStatus.RESOLVED_CREATOR]: [DisputeStatus.CLOSED],
  [DisputeStatus.CLOSED]: [],
};

export function canTransition(from: DisputeStatus, to: DisputeStatus): boolean {
  return DISPUTE_TRANSITIONS[from].includes(to);
}

/** The states in which an escrow is still held shut by this dispute. */
export const OPEN_DISPUTE_STATUSES: DisputeStatus[] = [
  DisputeStatus.OPEN,
  DisputeStatus.UNDER_REVIEW,
  DisputeStatus.ESCALATED,
];
