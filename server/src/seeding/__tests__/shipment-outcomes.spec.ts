import { ShipmentStatus } from '@prisma/client';

import { mayMarkReturned, mayReportLost, outcomeNotice } from '../shipment-outcomes';

describe('reporting a shipment lost', () => {
  it.each([ShipmentStatus.SHIPPED, ShipmentStatus.DELIVERED])('is allowed from %s', (status) => {
    expect(mayReportLost(status)).toEqual({ ok: true });
  });

  it('allows it from DELIVERED, which is the case worth having', () => {
    // The courier says delivered and the creator says nothing came. Those
    // disagree, and the disagreement is exactly what needs recording — a rule
    // that trusted the courier would leave the creator with no way to say so.
    expect(mayReportLost(ShipmentStatus.DELIVERED).ok).toBe(true);
  });

  it.each([ShipmentStatus.REQUESTED, ShipmentStatus.ADDRESS_PROVIDED])(
    'refuses from %s, because nothing has left',
    (status) => {
      const v = mayReportLost(status);
      expect(v.ok).toBe(false);
      expect(v).toHaveProperty('reason', expect.stringMatching(/has not been sent/));
    },
  );

  it('refuses after the creator confirmed receipt, and points at disputes', () => {
    // Calling it lost would erase their own confirmation.
    const v = mayReportLost(ShipmentStatus.CONFIRMED);
    expect(v.ok).toBe(false);
    expect(v).toHaveProperty('reason', expect.stringMatching(/raise a dispute/i));
  });

  it('refuses to report the same loss twice', () => {
    expect(mayReportLost(ShipmentStatus.LOST).ok).toBe(false);
  });

  it('refuses when it came back instead', () => {
    const v = mayReportLost(ShipmentStatus.RETURNED);
    expect(v.ok).toBe(false);
    expect(v).toHaveProperty('reason', expect.stringMatching(/not lost/));
  });
});

describe('marking a shipment returned', () => {
  it('is the brand’s to say, and nobody else’s', () => {
    // It means the product is physically back with them. A creator cannot know
    // a parcel reached somebody else's warehouse — and one who could mark it
    // returned could close a shipment they had actually kept.
    expect(mayMarkReturned(ShipmentStatus.SHIPPED, true)).toEqual({ ok: true });

    const v = mayMarkReturned(ShipmentStatus.SHIPPED, false);
    expect(v.ok).toBe(false);
    expect(v).toHaveProperty('reason', expect.stringMatching(/Only the brand/));
  });

  it('is allowed after the creator confirmed receipt', () => {
    // A loaned product received, used and sent back is the ordinary ending for
    // a loan, and refusing it would make that unrecordable.
    expect(mayMarkReturned(ShipmentStatus.CONFIRMED, true)).toEqual({ ok: true });
  });

  it.each([ShipmentStatus.REQUESTED, ShipmentStatus.ADDRESS_PROVIDED])(
    'refuses from %s, because nothing has left',
    (status) => {
      expect(mayMarkReturned(status, true).ok).toBe(false);
    },
  );

  it('refuses to mark the same return twice', () => {
    expect(mayMarkReturned(ShipmentStatus.RETURNED, true).ok).toBe(false);
  });

  it('checks who is asking before it checks the state', () => {
    // A creator asking about an unsent shipment should be told they may not do
    // this at all, not that the shipment is too early — the second reads as
    // "try again later" for something they will never be allowed to do.
    const v = mayMarkReturned(ShipmentStatus.REQUESTED, false);
    expect(v).toHaveProperty('reason', expect.stringMatching(/Only the brand/));
  });
});

describe('what the two of them are told', () => {
  it('says plainly that no money moved, and where money is decided', () => {
    // `declaredValueMinor` is real money and there is a dispute path that can
    // move it. What must never happen is a status change settling that
    // quietly, or a creator left guessing whether they still owe the work.
    const notice = outcomeNotice(ShipmentStatus.LOST, 1_500_000n);
    expect(notice).toMatch(/Nothing has been charged or refunded/);
    expect(notice).toMatch(/raise a dispute/);
    expect(notice).toContain('₹15,000');
  });

  it('says a return changes nothing about the deal', () => {
    const notice = outcomeNotice(ShipmentStatus.RETURNED, 250_000n);
    expect(notice).toMatch(/changes nothing about the deal/);
    expect(notice).toContain('₹2,500');
  });

  it('leaves the value out when none was declared', () => {
    // "declared at ₹0" reads as a worthless product rather than an unrecorded
    // one, and the two are not the same.
    expect(outcomeNotice(ShipmentStatus.LOST, 0n)).not.toMatch(/declared at/);
  });
});
