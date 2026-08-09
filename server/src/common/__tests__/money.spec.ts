import { absMinor, fromMinor, ratio, splitByPercent, toMinor } from '../money';

/**
 * The unit boundary. Everything below this line is why money is not a Float.
 */

describe('toMinor', () => {
  it('converts rupees to paise', () => {
    expect(toMinor(9500)).toBe(950000n);
    expect(toMinor(0)).toBe(0n);
  });

  it('handles the amounts that break naive multiplication', () => {
    // 19.99 * 100 is 1998.9999999999998 in binary floating point, and
    // BigInt() on that throws rather than rounding.
    expect(toMinor(19.99)).toBe(1999n);
    expect(toMinor(0.07)).toBe(7n);
    expect(toMinor(1234.56)).toBe(123456n);
  });

  it('refuses an amount finer than a paisa instead of guessing', () => {
    // 1.005 is the classic case: the nearest double is 1.00499999999999989,
    // so Math.round would return 100 paise when the caller meant 101. Neither
    // answer is recoverable from the input, so it is refused.
    expect(() => toMinor(1.005)).toThrow('finer than a paisa');
    expect(() => toMinor(0.001)).toThrow('finer than a paisa');
  });

  it('refuses a value that is not a number', () => {
    expect(() => toMinor(NaN)).toThrow('finite');
    expect(() => toMinor(Infinity)).toThrow('finite');
  });
});

describe('fromMinor', () => {
  it('is the exact inverse for whole rupees', () => {
    expect(fromMinor(950000n)).toBe(9500);
    expect(fromMinor(toMinor(1234.56))).toBe(1234.56);
  });
});

describe('splitByPercent', () => {
  it('keeps the parts adding up to the whole', () => {
    const { fee, net } = splitByPercent(10000n, 5);
    expect(fee).toBe(500n);
    expect(net).toBe(9500n);
    expect(fee + net).toBe(10000n);
  });

  it('gives the remainder to the larger part instead of losing it', () => {
    // 5% of 9999 paise is 499.95. Rounding both parts independently would
    // produce 500 + 9500 = 10000 — a paisa created out of nothing.
    const { fee, net } = splitByPercent(9999n, 5);
    expect(fee + net).toBe(9999n);
  });

  it('never loses a paisa across a thousand awkward amounts', () => {
    for (let total = 1n; total <= 1000n; total++) {
      const { fee, net } = splitByPercent(total, 5);
      expect(fee + net).toBe(total);
      expect(fee).toBeGreaterThanOrEqual(0n);
    }
  });

  it('stays exact at amounts where a Float would already have drifted', () => {
    // ₹10 crore in paise.
    const total = 100000000000n;
    const { fee, net } = splitByPercent(total, 5);
    expect(fee).toBe(5000000000n);
    expect(fee + net).toBe(total);
  });
});

describe('ratio', () => {
  it('keeps the fraction that BigInt division would truncate', () => {
    // 7n / 2n is 3n. The whole point of converting first.
    expect(ratio(7n, 2n)).toBe(3.5);
  });

  it('returns zero rather than dividing by zero', () => {
    expect(ratio(100n, 0n)).toBe(0);
  });
});

describe('absMinor', () => {
  it('works where Math.abs does not', () => {
    expect(absMinor(-250000n)).toBe(250000n);
    expect(absMinor(250000n)).toBe(250000n);
    // Math.abs would have thrown on a BigInt.
    expect(() => Math.abs(-250000n as never)).toThrow();
  });
});
