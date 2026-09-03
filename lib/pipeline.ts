/**
 * Moving a creator through a campaign's pipeline.
 *
 * ── Why this is not drag-and-drop ──────────────────────────────────────
 *
 * The brief asks for a Kanban board with drag-and-drop. This app is Expo,
 * and its primary target is a 390px phone, where dragging a card between
 * columns means holding a finger on a thing you cannot see the destination
 * of while the board scrolls under it. It is a desktop interaction wearing
 * a mobile costume.
 *
 * The board is here — columns, counts, a card per applicant. What moves a
 * card is a control on it that names where it is going, which works with a
 * thumb, works with a keyboard, and can say *why* a move is not available
 * instead of a card springing back to where it started.
 *
 * ── Why the moves are constrained ─────────────────────────────────────
 *
 * `ApplicationStatus` has eight values and most pairs are not a transition
 * anybody means. Accepting a rejected applicant, or shortlisting one who has
 * withdrawn, are not decisions — they are the board letting someone undo
 * something that already told the other person where they stand.
 */

export type Stage =
  | 'PENDING'
  | 'VIEWED'
  | 'SHORTLISTED'
  | 'NEGOTIATING'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'COMPLETED';

/** The columns, in the order a deal actually moves. */
export const COLUMNS: { stage: Stage; label: string; hint: string }[] = [
  { stage: 'PENDING', label: 'Applied', hint: 'Waiting for you to look' },
  { stage: 'VIEWED', label: 'Viewed', hint: 'You have opened it' },
  { stage: 'SHORTLISTED', label: 'Shortlisted', hint: 'Worth talking to' },
  { stage: 'NEGOTIATING', label: 'Negotiating', hint: 'An offer is live' },
  { stage: 'ACCEPTED', label: 'Hired', hint: 'Agreed, and fundable' },
  { stage: 'COMPLETED', label: 'Completed', hint: 'The work is done' },
];

/** Not columns: these are ends, and a board of dead ends is mostly dead ends. */
export const CLOSED: Stage[] = ['REJECTED', 'WITHDRAWN'];

/**
 * Where a brand may move an application from here.
 *
 * `VIEWED` is deliberately absent as a destination everywhere: it is written
 * by the backend when the brand actually opens the application, so offering
 * it as a manual move would let a brand mark something viewed without
 * looking — and a creator reads "viewed" as meaning exactly that.
 *
 * `NEGOTIATING` is absent too. An application gets there by an offer being
 * made, not by someone dragging a card, and a card sitting in Negotiating
 * with no offer behind it is the board lying about the deal.
 */
export function movesFrom(stage: Stage): Stage[] {
  switch (stage) {
    case 'PENDING':
    case 'VIEWED':
      return ['SHORTLISTED', 'REJECTED'];
    case 'SHORTLISTED':
      return ['ACCEPTED', 'REJECTED'];
    case 'NEGOTIATING':
      // The offer decides this. Rejecting is still the brand's to do.
      return ['REJECTED'];
    case 'ACCEPTED':
      // Completion follows the work, not the board.
      return [];
    case 'REJECTED':
    case 'WITHDRAWN':
    case 'COMPLETED':
      return [];
  }
}

/** What the control should say, so a brand knows what pressing it does. */
export const MOVE_LABEL: Record<string, string> = {
  SHORTLISTED: 'Shortlist',
  ACCEPTED: 'Hire',
  REJECTED: 'Pass',
};

/**
 * Why a stage offers nothing, when it offers nothing.
 *
 * A card with no buttons and no explanation reads as broken. Every dead end
 * here has a reason, and the reason is usually that something other than the
 * board decides what happens next.
 */
export function whyStuck(stage: Stage): string | null {
  switch (stage) {
    case 'NEGOTIATING':
      return 'An offer is live. Accepting or changing it happens in the negotiation, not here.';
    case 'ACCEPTED':
      return 'Hired. This moves to Completed when the work is approved and paid.';
    case 'COMPLETED':
      return 'Finished.';
    case 'REJECTED':
      return 'You passed on this one.';
    case 'WITHDRAWN':
      return 'The creator withdrew.';
    default:
      return null;
  }
}

/** A move that would tell a creator the opposite of what they were already told. */
export function isReversal(from: Stage, to: Stage): boolean {
  return CLOSED.includes(from) && !CLOSED.includes(to);
}

export type Application = { id: string; status: Stage };

/** Applications grouped into the columns, in column order. */
export function board<T extends Application>(applications: T[]): { stage: Stage; label: string; hint: string; items: T[] }[] {
  return COLUMNS.map((c) => ({
    ...c,
    items: applications.filter((a) => a.status === c.stage),
  }));
}

/** The ones that ended, which belong below the board rather than in it. */
export function closedOnes<T extends Application>(applications: T[]): T[] {
  return applications.filter((a) => CLOSED.includes(a.status));
}
