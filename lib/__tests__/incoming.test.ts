import { incoming, waitingLine, type AccrualRow, type EscrowRow } from '../incoming';

/**
 * The brief asked for projected earnings. Projecting affiliate income means
 * extrapolating a sales trend, and a creator with eleven sales has no trend.
 *
 * These pin the alternative: money that already exists, with what each amount
 * is waiting on — and a refusal to put a date on anything that waits on a
 * person deciding.
 */

const NOW = new Date('2026-09-03T12:00:00Z');

const escrow = (over: Partial<EscrowRow> = {}): EscrowRow => ({
  id: 'e1',
  status: 'FUNDED',
  creatorAmount: 142_500,
  releasedAmount: 0,
  brand: { name: 'Demo Brand' },
  campaign: { title: 'Autumn kit launch' },
  ...over,
});

const accrual = (over: Partial<AccrualRow> = {}): AccrualRow => ({
  id: 'a1',
  status: 'PENDING',
  commissionMinor: 30_000,
  payableAt: '2026-09-17T00:00:00Z',
  campaign: { title: 'Winter sale' },
  ...over,
});

describe('what counts', () => {
  it('counts funded escrow, as money waiting on approval', () => {
    const r = incoming([escrow()], [], NOW);
    expect(r.undatedMinor).toBe(142_500);
    expect(r.rows[0].waiting).toEqual({ on: 'approval', who: 'Demo Brand' });
  });

  it('ignores escrow the brand has not actually paid into', () => {
    // PENDING_PAYMENT is an intention, not money. Counting it would put a
    // figure here no bank has seen.
    const r = incoming([escrow({ status: 'PENDING_PAYMENT' })], [], NOW);
    expect(r.rows).toEqual([]);
    expect(r.undatedMinor).toBe(0);
  });

  it('counts only what is left after a partial release', () => {
    const r = incoming([escrow({ status: 'PARTIAL_RELEASE', releasedAmount: 42_500 })], [], NOW);
    expect(r.undatedMinor).toBe(100_000);
  });

  it('drops an escrow that has been fully paid out', () => {
    const r = incoming([escrow({ releasedAmount: 142_500 })], [], NOW);
    expect(r.rows).toEqual([]);
  });

  it('ignores a commission that was reversed or already paid', () => {
    const r = incoming([], [
      accrual({ id: 'x', status: 'CLAWED_BACK' }),
      accrual({ id: 'y', status: 'RELEASED' }),
    ], NOW);
    expect(r.rows).toEqual([]);
  });
});

describe('when each amount arrives', () => {
  it('dates a commission still in its refund window', () => {
    const r = incoming([], [accrual()], NOW);
    expect(r.datedMinor).toBe(30_000);
    expect(r.rows[0].waiting).toEqual({
      on: 'refund-window',
      until: new Date('2026-09-17T00:00:00Z'),
    });
  });

  it('treats a confirmed commission as ready, whatever the date said', () => {
    const r = incoming([], [accrual({ status: 'CONFIRMED' })], NOW);
    expect(r.readyMinor).toBe(30_000);
    expect(r.rows[0].waiting).toEqual({ on: 'payout' });
  });

  it('treats a window that has already closed as ready', () => {
    // The scheduled job that confirms these runs on its own clock. A creator
    // should not be told to wait for a date that has passed.
    const r = incoming([], [accrual({ payableAt: '2026-09-01T00:00:00Z' })], NOW);
    expect(r.rows[0].waiting).toEqual({ on: 'payout' });
  });

  it('does not invent a date when there is none', () => {
    const r = incoming([], [accrual({ payableAt: null })], NOW);
    expect(r.rows[0].waiting).toEqual({ on: 'payout' });
  });

  it('does not treat an unreadable date as a deadline', () => {
    const r = incoming([], [accrual({ payableAt: 'not a date' })], NOW);
    expect(r.rows[0].waiting).toEqual({ on: 'payout' });
  });
});

describe('the order it is read in', () => {
  it('puts ready money first, then dated, then what waits on a person', () => {
    // A creator reads this to answer "what can I count on this month". Money
    // with no date cannot be counted on for any month, so it goes last rather
    // than at the top where its size would dominate.
    const r = incoming(
      [escrow({ creatorAmount: 500_000 })],
      [accrual({ id: 'dated' }), accrual({ id: 'ready', status: 'CONFIRMED' })],
      NOW,
    );
    expect(r.rows.map((x) => x.waiting.on)).toEqual(['payout', 'refund-window', 'approval']);
  });

  it('orders dated money soonest first', () => {
    const r = incoming([], [
      accrual({ id: 'later', payableAt: '2026-10-01T00:00:00Z' }),
      accrual({ id: 'sooner', payableAt: '2026-09-10T00:00:00Z' }),
    ], NOW);
    expect(r.rows.map((x) => x.id)).toEqual(['commission-sooner', 'commission-later']);
  });
});

describe('totals', () => {
  it('keeps the three apart rather than adding them into one number', () => {
    // One total would say "you have ₹6,725 coming", which is true of no
    // particular week and misleading about all of them.
    const r = incoming([escrow()], [accrual(), accrual({ id: 'a2', status: 'CONFIRMED' })], NOW);
    expect(r.readyMinor).toBe(30_000);
    expect(r.datedMinor).toBe(30_000);
    expect(r.undatedMinor).toBe(142_500);
  });

  it('is all zeros with nothing coming', () => {
    expect(incoming([], [], NOW)).toEqual({
      readyMinor: 0, datedMinor: 0, undatedMinor: 0, rows: [],
    });
  });
});

describe('waitingLine', () => {
  it('names the brand rather than a date it cannot know', () => {
    expect(waitingLine({ on: 'approval', who: 'Demo Brand' }))
      .toBe('Once Demo Brand approves your work');
  });

  it('gives the date a refund window closes', () => {
    expect(waitingLine({ on: 'refund-window', until: new Date('2026-09-17T00:00:00Z') }))
      .toContain('17 Sep');
  });

  it('says plainly when money can be taken now', () => {
    expect(waitingLine({ on: 'payout' })).toBe('Ready to withdraw');
  });
});
