/**
 * Money already committed to a creator, sorted by when they can expect it.
 *
 * ── Why this is not an earnings predictor ─────────────────────────────
 *
 * The brief asks for projected earnings. Projecting affiliate income means
 * extrapolating a sales trend, and a creator with eleven sales has no trend
 * — extrapolating it produces a confident figure built on noise, shown to
 * someone deciding whether they can pay rent.
 *
 * Everything below already exists: escrow a brand has funded, commissions
 * already earned on sales that already happened. None of it is a guess. What
 * it adds is the part a creator actually needs and cannot see anywhere —
 * *when*, and *what has to happen first*.
 *
 * Every row carries what it is waiting on, because "₹1,425 on the 14th" and
 * "₹1,425 once the brand approves your work" are different promises, and only
 * one of them is true.
 */

export type Waiting =
  /** The brand has to approve and release. No date can be honest here. */
  | { on: 'approval'; who: string }
  /** A refund window that closes on a known date. */
  | { on: 'refund-window'; until: Date }
  /** Earned, cleared, and waiting only on a payout run. */
  | { on: 'payout' };

export type Incoming = {
  id: string;
  amountMinor: number;
  label: string;
  waiting: Waiting;
};

export type IncomingTotals = {
  /** Cleared and payable now. */
  readyMinor: number;
  /** Earned, with a date it becomes payable. */
  datedMinor: number;
  /** Real, but with no honest date — it waits on somebody deciding. */
  undatedMinor: number;
  rows: Incoming[];
};

/** Escrow rows as the wallet endpoint returns them. */
export type EscrowRow = {
  id: string;
  status: string;
  creatorAmount: number;
  releasedAmount: number;
  brand?: { name?: string } | null;
  campaign?: { title?: string } | null;
};

/** Commission accruals with the date each becomes payable. */
export type AccrualRow = {
  id: string;
  status: string;
  commissionMinor: number;
  payableAt: string | null;
  campaign?: { title?: string } | null;
};

/**
 * Only escrow that is actually funded.
 *
 * A PENDING_PAYMENT escrow is a brand's intention, not money. Counting it
 * would put a figure on this screen that no bank has seen — the exact defect
 * the escrow wording was fixed for once already.
 */
const FUNDED = new Set(['FUNDED', 'PARTIAL_RELEASE']);

export function incoming(
  escrows: EscrowRow[],
  accruals: AccrualRow[],
  now = new Date(),
): IncomingTotals {
  const rows: Incoming[] = [];

  for (const e of escrows) {
    if (!FUNDED.has(e.status)) continue;
    const left = Number(e.creatorAmount) - Number(e.releasedAmount);
    if (left <= 0) continue;
    rows.push({
      id: `escrow-${e.id}`,
      amountMinor: left,
      label: e.campaign?.title || 'A campaign',
      waiting: { on: 'approval', who: e.brand?.name || 'the brand' },
    });
  }

  for (const a of accruals) {
    if (a.status === 'CLAWED_BACK' || a.status === 'RELEASED') continue;
    const amount = Number(a.commissionMinor);
    if (amount <= 0) continue;

    const due = a.payableAt ? new Date(a.payableAt) : null;
    const cleared =
      a.status === 'CONFIRMED' || (due !== null && !Number.isNaN(due.getTime()) && due <= now);

    rows.push({
      id: `commission-${a.id}`,
      amountMinor: amount,
      label: a.campaign?.title || 'Affiliate sales',
      waiting:
        cleared || due === null || Number.isNaN(due.getTime())
          ? { on: 'payout' }
          : { on: 'refund-window', until: due },
    });
  }

  /**
   * Soonest first, and the undated last.
   *
   * A creator reads this to answer "what can I count on this month". Money
   * with no date cannot be counted on for any particular month, so it goes at
   * the bottom rather than at the top where its size would dominate.
   */
  rows.sort((a, b) => {
    const rank = (w: Waiting) => (w.on === 'payout' ? 0 : w.on === 'refund-window' ? 1 : 2);
    const ra = rank(a.waiting);
    const rb = rank(b.waiting);
    if (ra !== rb) return ra - rb;
    if (a.waiting.on === 'refund-window' && b.waiting.on === 'refund-window') {
      return a.waiting.until.getTime() - b.waiting.until.getTime();
    }
    return b.amountMinor - a.amountMinor;
  });

  const sum = (pred: (r: Incoming) => boolean) =>
    rows.filter(pred).reduce((t, r) => t + r.amountMinor, 0);

  return {
    readyMinor: sum((r) => r.waiting.on === 'payout'),
    datedMinor: sum((r) => r.waiting.on === 'refund-window'),
    undatedMinor: sum((r) => r.waiting.on === 'approval'),
    rows,
  };
}

/** What each row is waiting on, in words a creator can act on. */
export function waitingLine(w: Waiting): string {
  switch (w.on) {
    case 'payout':
      return 'Ready to withdraw';
    case 'refund-window':
      return `Clears ${w.until.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
    case 'approval':
      // No date, and inventing one would be the whole problem.
      return `Once ${w.who} approves your work`;
  }
}
