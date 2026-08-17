import {
  agreedSplit, availableAction, dealState, moneyExplanation, moneyHeadline, moneyState, paise,
  timeline, type Cancellation, type EscrowMoney,
} from '../resolution';

/**
 * What a party is told about their own money, and what they are not.
 *
 * The backend gap these tests defend: `Refund` — the record that knows whether
 * a refund is processing, refused or unconfirmed — is readable by four services
 * and none of them is party-facing. What a party can see is `escrow.refundedAt`,
 * written only by the settlement webhook. So the platform knows one bit:
 * settled, or not settled yet.
 *
 * Every test below exists to stop that one bit being inflated into a promise.
 */

const BRAND = 'brand-1';
const CREATOR = 'creator-1';

const proposal = (over: Partial<Cancellation> = {}): Cancellation => ({
  id: 'c1',
  status: 'PROPOSED',
  reason: 'The campaign was shelved.',
  initiatedById: BRAND,
  acceptedById: null,
  acceptedAt: null,
  proposedRefund: 300_000,
  proposedRelease: 0,
  createdAt: '2026-08-01T10:00:00.000Z',
  ...over,
});

const escrow = (over: Partial<EscrowMoney> = {}): EscrowMoney => ({
  status: 'FUNDED',
  amount: 300_000,
  releasedAmount: 0,
  refundedAt: null,
  ...over,
});

describe('paise', () => {
  it('reads BigInt sent as a string', () => {
    // Prisma serialises BigInt as a string; treating it as a number silently
    // would give NaN on exactly the values that matter.
    expect(paise('300000')).toBe(300_000);
  });

  it('treats absence as zero rather than NaN', () => {
    expect(paise(null)).toBe(0);
    expect(paise(undefined)).toBe(0);
  });
});

describe('whose move it is', () => {
  it('says nothing when no cancellation exists', () => {
    expect(dealState(null, CREATOR)).toBe('no-cancellation');
  });

  it('tells the proposer they are waiting', () => {
    expect(dealState(proposal({ initiatedById: BRAND }), BRAND)).toBe('awaiting-other-party');
  });

  it('tells the other side that they owe an answer', () => {
    // Getting this backwards would tell someone their deal is stuck when it is
    // stuck on them.
    expect(dealState(proposal({ initiatedById: BRAND }), CREATOR)).toBe('awaiting-you');
  });

  it('reads the settled outcomes straight from the server', () => {
    expect(dealState(proposal({ status: 'ACCEPTED' }), CREATOR)).toBe('agreed');
    expect(dealState(proposal({ status: 'REJECTED' }), CREATOR)).toBe('rejected');
    expect(dealState(proposal({ status: 'WITHDRAWN' }), CREATOR)).toBe('withdrawn');
  });
});

describe('where the money is', () => {
  it('is held while nothing has been agreed', () => {
    expect(moneyState(escrow(), proposal())).toBe('held');
    expect(moneyState(escrow(), null)).toBe('held');
  });

  it('is still held after a rejection', () => {
    // A declined proposal moves nothing, and must not read as an outcome.
    expect(moneyState(escrow(), proposal({ status: 'REJECTED' }))).toBe('held');
  });

  it('is returned only when the provider confirmed it', () => {
    const settled = escrow({ status: 'CANCELLED', refundedAt: '2026-08-03T09:00:00.000Z' });
    expect(moneyState(settled, proposal({ status: 'ACCEPTED' }))).toBe('returned');
  });

  /**
   * The assertion this whole module exists for.
   *
   * Both sides agreeing is a fact about an agreement. It is not a fact about a
   * payment, and it must never be allowed to imply one.
   */
  it('does NOT say returned merely because both sides agreed', () => {
    const agreedNotSettled = escrow({ status: 'CANCELLED', refundedAt: null });
    expect(moneyState(agreedNotSettled, proposal({ status: 'ACCEPTED' }))).toBe('awaiting-provider');
  });

  it('says nothing was owed when the split refunded nothing', () => {
    const fullyReleased = escrow({ status: 'CANCELLED', releasedAmount: 285_000 });
    const split = proposal({ status: 'ACCEPTED', proposedRefund: 0, proposedRelease: 285_000 });
    expect(moneyState(fullyReleased, split)).toBe('nothing-to-return');
  });
});

describe('what a party is told about an unsettled refund', () => {
  const text = moneyExplanation('awaiting-provider');

  it('does not promise the money is coming', () => {
    expect(text).not.toMatch(/will be|on its way|guarantee|expect|shortly|soon/i);
  });

  it('does not estimate when', () => {
    // No ETA exists anywhere in the backend, so inventing one is a lie with a
    // deadline attached.
    expect(text).not.toMatch(/\b\d+\s*(hour|day|week|business)/i);
  });

  it('does not claim it failed either', () => {
    // Unsettled is not refused. The record that could tell them apart is
    // staff-only.
    expect(text).not.toMatch(/failed|refused|rejected|lost/i);
  });

  it('names the condition under which it would be called returned', () => {
    expect(text).toMatch(/provider confirm/i);
  });

  it('offers a route out rather than leaving them stuck', () => {
    expect(text).toMatch(/support/i);
  });

  it('never headlines an unsettled refund as complete', () => {
    expect(moneyHeadline('awaiting-provider')).toBe('Not back yet');
    expect(moneyHeadline('awaiting-provider')).not.toMatch(/complete|done|returned|success/i);
  });
});

describe('the timeline', () => {
  it('is empty when there is no cancellation', () => {
    expect(timeline(null, escrow())).toEqual([]);
  });

  it('stops at a rejection instead of drawing a refund that will never happen', () => {
    const steps = timeline(proposal({ status: 'REJECTED' }), escrow());
    expect(steps.map((s) => s.key)).toEqual(['proposed', 'rejected']);
    expect(steps.some((s) => s.key === 'settled')).toBe(false);
  });

  it('stops at a withdrawal too', () => {
    const steps = timeline(proposal({ status: 'WITHDRAWN' }), escrow());
    expect(steps.map((s) => s.key)).toEqual(['proposed', 'withdrawn']);
  });

  it('waits on an answer while a proposal is open', () => {
    const steps = timeline(proposal(), escrow());
    expect(steps.at(-1)).toMatchObject({ key: 'answer', state: 'current' });
  });

  it('ends at agreement when nothing was owed back', () => {
    const steps = timeline(
      proposal({ status: 'ACCEPTED', proposedRefund: 0, proposedRelease: 285_000 }),
      escrow({ releasedAmount: 285_000 }),
    );
    expect(steps.map((s) => s.key)).toEqual(['proposed', 'accepted']);
  });

  it('leaves settlement current — never done — until the provider confirms', () => {
    const steps = timeline(proposal({ status: 'ACCEPTED' }), escrow({ refundedAt: null }));
    const settled = steps.find((s) => s.key === 'settled')!;
    expect(settled.state).toBe('current');
    expect(settled.at).toBeNull();
  });

  it('marks settlement done, with its real date, once confirmed', () => {
    const at = '2026-08-03T09:00:00.000Z';
    const steps = timeline(proposal({ status: 'ACCEPTED' }), escrow({ refundedAt: at }));
    expect(steps.find((s) => s.key === 'settled')).toMatchObject({ state: 'done', at });
  });

  it('never invents a timestamp for a step that has none', () => {
    // A step showing a date it does not have is a fabricated event.
    const steps = timeline(proposal({ status: 'ACCEPTED' }), escrow());
    for (const step of steps) {
      if (step.at !== null) expect(step.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
  });
});

describe('what this person may do', () => {
  it('offers an answer only to the side that owes one', () => {
    expect(availableAction(proposal({ initiatedById: BRAND }), CREATOR)).toBe('accept-or-reject');
  });

  it('offers withdrawal only to whoever proposed it', () => {
    expect(availableAction(proposal({ initiatedById: BRAND }), BRAND)).toBe('withdraw');
  });

  it('offers nothing once it is settled', () => {
    for (const status of ['ACCEPTED', 'REJECTED', 'WITHDRAWN'] as const) {
      expect(availableAction(proposal({ status }), CREATOR)).toBe('none');
      expect(availableAction(proposal({ status }), BRAND)).toBe('none');
    }
  });

  it('offers nothing when there is no proposal', () => {
    expect(availableAction(null, CREATOR)).toBe('none');
  });
});

describe('the agreed split', () => {
  it('is read from the proposal, never recomputed', () => {
    // The server froze these numbers when the proposal was made and refuses the
    // acceptance if the deal has moved since. Recomputing them here would
    // create a second answer to what the two sides agreed.
    expect(agreedSplit(proposal({ proposedRelease: '142500', proposedRefund: '150000' })))
      .toEqual({ toCreator: 142_500, toBrand: 150_000 });
  });

  it('is nothing when there is no proposal', () => {
    expect(agreedSplit(null)).toBeNull();
  });
});
