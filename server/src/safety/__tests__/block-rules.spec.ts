import { EscrowStatus } from '@prisma/client';

import { ESCROW_HOLDS_MONEY, mayBlock, mayMessage, mayReport, urgencyOf } from '../block-rules';

const A = 'user-a';
const B = 'user-b';

describe('blocking', () => {
  it('is allowed between two people with no money between them', () => {
    expect(mayBlock(A, B, 0)).toEqual({ allowed: true });
  });

  it('is refused while an escrow still holds money', () => {
    // The point of the rule: a block would cut off the only channel where the
    // deal is discussed, which is a way to strand somebody's money and then
    // decline to talk about it.
    const verdict = mayBlock(A, B, 1);
    expect(verdict.allowed).toBe(false);
    expect(verdict).toHaveProperty('reason', expect.stringMatching(/still holding money/));
    expect(verdict).toHaveProperty('reason', expect.stringMatching(/dispute/i));
  });

  it('counts more than one escrow in the refusal', () => {
    const verdict = mayBlock(A, B, 3);
    expect(verdict).toHaveProperty('reason', expect.stringContaining('3 escrows'));
  });

  it('refuses self-blocking before anything else', () => {
    expect(mayBlock(A, A, 0)).toEqual({
      allowed: false,
      reason: 'You cannot block yourself.',
    });
  });

  describe('which escrow states hold money', () => {
    it('holds for FUNDED and PARTIAL_RELEASE', () => {
      expect([...ESCROW_HOLDS_MONEY].sort()).toEqual(
        [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE].sort(),
      );
    });

    it('does not hold for a settled or unpaid escrow', () => {
      // PENDING_PAYMENT has no money in it yet; RELEASED, REFUNDED and
      // CANCELLED are history. None of them should stop somebody protecting
      // themselves, and treating them as live would make blocking impossible
      // for anyone who has ever worked with the person.
      for (const settled of [
        EscrowStatus.PENDING_PAYMENT,
        EscrowStatus.RELEASED,
        EscrowStatus.REFUNDED,
      ]) {
        expect(ESCROW_HOLDS_MONEY).not.toContain(settled);
      }
    });
  });
});

describe('messaging', () => {
  it('passes when there is no block', () => {
    expect(mayMessage(false)).toBe(true);
  });

  it('stops when there is one, in whichever direction', () => {
    expect(mayMessage(true)).toBe(false);
  });
});

describe('reporting', () => {
  it('is allowed with no open report outstanding', () => {
    expect(mayReport(A, B, false)).toEqual({ allowed: true });
  });

  it('refuses a second open report about the same person', () => {
    const verdict = mayReport(A, B, true);
    expect(verdict.allowed).toBe(false);
    // And says why, so it does not read as the report being lost.
    expect(verdict).toHaveProperty('reason', expect.stringMatching(/already have a report/));
  });

  it('refuses reporting yourself', () => {
    expect(mayReport(A, A, false)).toEqual({
      allowed: false,
      reason: 'You cannot report yourself.',
    });
  });
});

describe('urgency', () => {
  it('puts harassment first', () => {
    expect(urgencyOf('HARASSMENT', 0)).toBe('urgent');
  });

  it('promotes anything against somebody already found against', () => {
    // A second complaint about a person staff have already upheld one about is
    // not a fresh accusation, and the queue should not treat it as one.
    expect(urgencyOf('SPAM', 1)).toBe('urgent');
    expect(urgencyOf('OTHER', 5)).toBe('urgent');
  });

  it('elevates the money reasons', () => {
    for (const reason of ['OFF_PLATFORM_PAYMENT', 'SCAM', 'IMPERSONATION']) {
      expect(urgencyOf(reason, 0)).toBe('elevated');
    }
  });

  it('leaves the rest as ordinary queue', () => {
    expect(urgencyOf('SPAM', 0)).toBe('normal');
    expect(urgencyOf('INAPPROPRIATE_CONTENT', 0)).toBe('normal');
    expect(urgencyOf('OTHER', 0)).toBe('normal');
  });

  it('does not invent a band for a reason it does not know', () => {
    // The column is an enum, but this function takes a string so it can be
    // used from the queue without a cast. An unknown value must fall to the
    // back, never to the front.
    expect(urgencyOf('SOMETHING_NEW', 0)).toBe('normal');
  });
});
