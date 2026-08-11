import { MilestoneStatus } from '@prisma/client';

/**
 * What may follow what, in one place — same reasoning as the contract and
 * dispute state machines. A lifecycle scattered as `if (status === …)` is one
 * somebody eventually routes around, and the route around is always "just set
 * the status".
 *
 * This one carries money: an APPROVED milestone is what authorises releasing
 * its amount from escrow, so a transition into APPROVED is a financial
 * decision and not a label change.
 */
export const MILESTONE_TRANSITIONS: Record<MilestoneStatus, MilestoneStatus[]> = {
  // The creator picks the work up.
  [MilestoneStatus.PENDING]: [MilestoneStatus.IN_PROGRESS, MilestoneStatus.SUBMITTED],
  [MilestoneStatus.IN_PROGRESS]: [MilestoneStatus.SUBMITTED],
  // The brand either accepts the work or sends it back.
  [MilestoneStatus.SUBMITTED]: [MilestoneStatus.APPROVED, MilestoneStatus.REVISION_REQUESTED],
  // A revision goes back for another submission. There is no path from here
  // straight to APPROVED: approving work that was sent back without seeing it
  // again is how a creator gets paid for something nobody re-checked.
  [MilestoneStatus.REVISION_REQUESTED]: [MilestoneStatus.SUBMITTED],
  // PAID is set by the release, never by a status call — see the service.
  [MilestoneStatus.APPROVED]: [MilestoneStatus.PAID],
  [MilestoneStatus.PAID]: [],
};

export function canTransition(from: MilestoneStatus, to: MilestoneStatus): boolean {
  return MILESTONE_TRANSITIONS[from].includes(to);
}

/** Work the creator still has to do something about. */
export const CREATOR_ACTIONABLE: MilestoneStatus[] = [
  MilestoneStatus.PENDING,
  MilestoneStatus.IN_PROGRESS,
  MilestoneStatus.REVISION_REQUESTED,
];

/** Approved but not yet paid — the milestones a release can draw against. */
export const PAYABLE: MilestoneStatus[] = [MilestoneStatus.APPROVED];
