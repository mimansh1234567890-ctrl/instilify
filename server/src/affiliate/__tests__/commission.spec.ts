import {
  accrualFor,
  assertValidBps,
  commissionOn,
  InvalidCommissionRate,
  InvalidSaleAmount,
  payableAt,
  poolHeadroom,
  rateFor,
  withinAttributionWindow,
} from '../commission';

/**
 * The arithmetic that decides what a creator is paid.
 *
 * The comparisons against float maths are the point of several of these:
 * `ReferralCode.commissionRate` is a Float, and these assert what that would
 * have produced so the difference is visible rather than argued about.
 */

describe('commissionOn', () => {
  it('takes the rate exactly, in paise', () => {
    // ₹1,000.00 at 10%
    expect(commissionOn(100_000n, 1000)).toBe(10_000n);
    // ₹2,500.00 at 15%
    expect(commissionOn(250_000n, 1500)).toBe(37_500n);
  });

  it('rounds down, so a pool cannot be overdrawn by rounding', () => {
    // ₹1,999.99 at 20% is 39,999.8 paise. There is no eight tenths of a paisa.
    expect(commissionOn(199_999n, 2000)).toBe(39_999n);
    // ₹0.99 at 33% is 32.67 paise.
    expect(commissionOn(99n, 3300)).toBe(32n);
  });

  it('never disagrees with itself the way float maths does', () => {
    // What a Float rate would have produced for the same inputs. Not asserted
    // as correct — asserted as *different*, which is the whole reason this
    // file exists.
    const viaFloat = (paise: number, pct: number) => Math.round(paise * (pct / 100));
    expect(viaFloat(199_999, 20)).toBe(40_000); // rounds up, over the true value
    expect(commissionOn(199_999n, 2000)).toBe(39_999n);
  });

  it('is exact on values a float loses', () => {
    // 0.1 + 0.2 territory: a large sale at an awkward rate.
    expect(commissionOn(999_999_999n, 333)).toBe(33_299_999n);
    expect(commissionOn(1n, 5000)).toBe(0n); // half a paisa is nothing
  });

  it('handles the boundaries', () => {
    expect(commissionOn(100_000n, 0)).toBe(0n);
    expect(commissionOn(100_000n, 10_000)).toBe(100_000n); // the whole sale
    expect(commissionOn(0n, 2500)).toBe(0n);
  });

  it('refuses a rate that is not whole basis points', () => {
    expect(() => commissionOn(100_000n, 12.5)).toThrow(InvalidCommissionRate);
  });

  it('refuses a rate above 100% or below zero', () => {
    expect(() => commissionOn(100_000n, 10_001)).toThrow(InvalidCommissionRate);
    expect(() => commissionOn(100_000n, -1)).toThrow(InvalidCommissionRate);
  });

  it('refuses a negative sale, because a reversal is a clawback', () => {
    expect(() => commissionOn(-100n, 1000)).toThrow(InvalidSaleAmount);
  });
});

describe('rateFor', () => {
  it('uses the campaign rate when there is no override', () => {
    expect(rateFor(1000, null)).toBe(1000);
    expect(rateFor(1000, undefined)).toBe(1000);
  });

  it('lets an override win, including a lower one', () => {
    expect(rateFor(1000, 1500)).toBe(1500);
    expect(rateFor(1000, 500)).toBe(500);
  });

  it('honours an override of zero rather than falling back', () => {
    // The case a `||` would get wrong: a creator explicitly on 0% is not a
    // creator on the campaign default.
    expect(rateFor(1000, 0)).toBe(0);
  });

  it('refuses an invalid override rather than silently using the campaign rate', () => {
    expect(() => rateFor(1000, 20_000)).toThrow(InvalidCommissionRate);
  });
});

describe('assertValidBps', () => {
  it.each([0, 1, 500, 10_000])('accepts %d', (bps) => {
    expect(() => assertValidBps(bps)).not.toThrow();
  });
  it.each([-1, 10_001, 1.5, NaN, Infinity])('refuses %p', (bps) => {
    expect(() => assertValidBps(bps)).toThrow(InvalidCommissionRate);
  });
});

describe('withinAttributionWindow', () => {
  const clicked = new Date('2026-09-01T00:00:00Z');

  it('counts a sale inside the window', () => {
    expect(withinAttributionWindow(clicked, new Date('2026-09-15T00:00:00Z'), 30)).toBe(true);
  });

  it('counts a sale on the last moment of the window', () => {
    expect(withinAttributionWindow(clicked, new Date('2026-10-01T00:00:00Z'), 30)).toBe(true);
  });

  it('does not count a sale a second past it', () => {
    expect(withinAttributionWindow(clicked, new Date('2026-10-01T00:00:01Z'), 30)).toBe(false);
  });

  it('does not count a sale that happened before the click', () => {
    // A clock skewed backwards on one machine must not pay a commission on a
    // sale that had already happened.
    expect(withinAttributionWindow(clicked, new Date('2026-08-31T23:59:59Z'), 30)).toBe(false);
  });

  it('treats a zero-day window as same-instant only', () => {
    expect(withinAttributionWindow(clicked, clicked, 0)).toBe(true);
    expect(withinAttributionWindow(clicked, new Date('2026-09-01T00:00:01Z'), 0)).toBe(false);
  });

  it('refuses a nonsense window rather than attributing everything', () => {
    expect(withinAttributionWindow(clicked, new Date('2026-09-02T00:00:00Z'), -1)).toBe(false);
    expect(withinAttributionWindow(clicked, new Date('2026-09-02T00:00:00Z'), 1.5)).toBe(false);
  });
});

describe('payableAt', () => {
  it('adds the hold to the sale date', () => {
    expect(payableAt(new Date('2026-09-01T10:00:00Z'), 14).toISOString())
      .toBe('2026-09-15T10:00:00.000Z');
  });

  it('crosses a month boundary without landing on a date that does not exist', () => {
    // The bug this project already hit once in getMonthlyRevenue: 31 June.
    expect(payableAt(new Date('2026-05-31T00:00:00Z'), 30).toISOString())
      .toBe('2026-06-30T00:00:00.000Z');
  });

  it('treats a zero or negative hold as payable immediately', () => {
    const sale = new Date('2026-09-01T00:00:00Z');
    expect(payableAt(sale, 0).getTime()).toBe(sale.getTime());
    expect(payableAt(sale, -5).getTime()).toBe(sale.getTime());
  });
});

describe('poolHeadroom', () => {
  it('counts accrued money as spoken for, not only released money', () => {
    // The reading that matters: ₹1,000 funded, ₹300 accrued and unpaid,
    // ₹200 released leaves ₹500 — not ₹800.
    expect(poolHeadroom({ fundedMinor: 100_000n, accruedMinor: 30_000n, releasedMinor: 20_000n }))
      .toBe(50_000n);
  });

  it('never reports negative headroom', () => {
    expect(poolHeadroom({ fundedMinor: 10_000n, accruedMinor: 30_000n, releasedMinor: 0n }))
      .toBe(0n);
  });

  it('is the whole pool when nothing has been claimed', () => {
    expect(poolHeadroom({ fundedMinor: 100_000n, accruedMinor: 0n, releasedMinor: 0n }))
      .toBe(100_000n);
  });
});

describe('accrualFor', () => {
  const pool = (funded: bigint, accrued = 0n, released = 0n) => ({
    fundedMinor: funded, accruedMinor: accrued, releasedMinor: released,
  });

  it('accrues the whole commission when the pool covers it', () => {
    expect(accrualFor(10_000n, pool(100_000n)))
      .toEqual({ accrue: true, amountMinor: 10_000n, capped: false });
  });

  it('caps at what is left rather than promising money nobody funded', () => {
    expect(accrualFor(30_000n, pool(100_000n, 80_000n)))
      .toEqual({ accrue: true, amountMinor: 20_000n, capped: true });
  });

  it('says the pool is empty rather than accruing zero silently', () => {
    // Zero and "there is nothing here" read the same on a screen unless the
    // caller is told which it is.
    expect(accrualFor(10_000n, pool(100_000n, 100_000n)))
      .toEqual({ accrue: false, reason: 'pool-empty' });
  });

  it('accrues exactly the last paisa in the pool', () => {
    expect(accrualFor(5n, pool(100_000n, 99_999n)))
      .toEqual({ accrue: true, amountMinor: 1n, capped: true });
  });

  it('never lets the sum of accruals exceed what was funded', () => {
    // The invariant, exercised rather than asserted once: ten sales against a
    // pool that covers three and a half of them.
    let accrued = 0n;
    const funded = 35_000n;
    for (let i = 0; i < 10; i++) {
      const d = accrualFor(10_000n, pool(funded, accrued));
      if (!d.accrue) break;
      accrued += d.amountMinor;
    }
    expect(accrued).toBe(funded);
  });
});
