import { splitByBps, splitByPercent } from '../money';
import { DEFAULT_PLATFORM_FEE_BPS, MAX_PLATFORM_FEE_BPS } from '../../config/env.validation';

/**
 * The rate became configuration, so these guard the properties that used to be
 * guaranteed by it being a literal 5.
 */
describe('platform fee in basis points', () => {
  it('matches the 5% the platform charged before the rate was configurable', () => {
    // The regression that matters most: existing deals must price identically.
    for (const total of [10_000n, 9_999n, 123_456n, 1n, 7n]) {
      expect(splitByBps(total, DEFAULT_PLATFORM_FEE_BPS)).toEqual(splitByPercent(total, 5));
    }
  });

  it('keeps fee + net exactly equal to the funded amount at every rate', () => {
    // creatorAmount + platformFee = amount is the invariant the whole escrow
    // state machine rests on; a rounding bug here would break cancellation.
    for (const bps of [0, 1, 250, 500, 999, 3_000]) {
      for (const total of [1n, 7n, 9_999n, 100_000n, 333_333n]) {
        const { fee, net } = splitByBps(total, bps);
        expect(fee + net).toBe(total);
      }
    }
  });

  it('never rounds the platform’s own cut upward', () => {
    // splitOnCancellation relies on this direction: the remainder belongs to
    // the counterparty, not to Instilify.
    const { fee } = splitByBps(9_999n, 500);
    expect(fee).toBe(499n); // 499.95 paise floored
  });

  it('refuses a fractional rate rather than silently rounding it', () => {
    // 2.675% is not representable in binary. The old percent-based helper
    // rounded it away; money must not depend on that.
    expect(() => splitByBps(10_000n, 267.5)).toThrow(/integer/);
  });

  it('refuses a negative or impossible rate', () => {
    expect(() => splitByBps(10_000n, -1)).toThrow(/out of range/);
    expect(() => splitByBps(10_000n, 10_001)).toThrow(/out of range/);
  });

  it('caps the configurable maximum well below the whole deal', () => {
    expect(MAX_PLATFORM_FEE_BPS).toBeLessThan(10_000);
    expect(DEFAULT_PLATFORM_FEE_BPS).toBeLessThanOrEqual(MAX_PLATFORM_FEE_BPS);
  });

  it('charges nothing at a zero rate', () => {
    expect(splitByBps(50_000n, 0)).toEqual({ fee: 0n, net: 50_000n });
  });
});
