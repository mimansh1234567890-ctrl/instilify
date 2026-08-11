import { paiseToRupeeString, rupeesToPaise } from '../cashfree.provider';

/**
 * The unit boundary, which is the sharpest edge in the Cashfree adapter.
 *
 * The ledger is paise (BigInt); Cashfree's API is rupees as a decimal. Stripe
 * took minor units, so the old adapter passed amounts straight through —
 * doing that here would divide or multiply every transaction by a hundred.
 * These pin the conversion in both directions, including the cases where a
 * float would quietly lose the money.
 */

describe('paiseToRupeeString', () => {
  it('converts whole rupees', () => {
    expect(paiseToRupeeString(1_900_000n)).toBe('19000.00');
    expect(paiseToRupeeString(100n)).toBe('1.00');
  });

  it('keeps both decimal places', () => {
    expect(paiseToRupeeString(1n)).toBe('0.01');
    expect(paiseToRupeeString(10n)).toBe('0.10');
    expect(paiseToRupeeString(105n)).toBe('1.05');
    expect(paiseToRupeeString(199n)).toBe('1.99');
  });

  it('handles zero and negatives', () => {
    expect(paiseToRupeeString(0n)).toBe('0.00');
    expect(paiseToRupeeString(-2_550n)).toBe('-25.50');
  });

  it('does not lose precision on amounts a float would round', () => {
    // 0.1 + 0.2 !== 0.3 is why this codebase is BigInt throughout; the
    // conversion must not reintroduce it at the very last step.
    expect(paiseToRupeeString(1_000_000_007n)).toBe('10000000.07');
    expect(paiseToRupeeString(999_999_999_99n)).toBe('999999999.99');
  });
});

describe('rupeesToPaise', () => {
  it('reads decimals back exactly', () => {
    expect(rupeesToPaise('19000.00')).toBe(1_900_000n);
    expect(rupeesToPaise('1.05')).toBe(105n);
    expect(rupeesToPaise('0.01')).toBe(1n);
  });

  it('accepts a number as well as a string', () => {
    expect(rupeesToPaise(25.5)).toBe(2_550n);
    expect(rupeesToPaise(100)).toBe(10_000n);
  });

  it('pads a single decimal place rather than dropping it', () => {
    // "1.5" is one rupee fifty paise, not one rupee five paise.
    expect(rupeesToPaise('1.5')).toBe(150n);
  });

  it('handles a missing decimal and negatives', () => {
    expect(rupeesToPaise('42')).toBe(4_200n);
    expect(rupeesToPaise('-25.50')).toBe(-2_550n);
  });

  it('round-trips every amount the product actually charges', () => {
    // ₹1 through ₹1,00,000, plus the odd ones.
    for (const paise of [100n, 1_000n, 10_000n, 500_000n, 2_000_000n, 10_000_000n, 1n, 99n, 1_900_000n]) {
      expect(rupeesToPaise(paiseToRupeeString(paise))).toBe(paise);
    }
  });
});
