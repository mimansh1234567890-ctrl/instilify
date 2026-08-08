import { fromMinor, money, moneyShort, parseMoney, toMinor } from '../money';

describe('money', () => {
  it('groups digits the Indian way, not the Western way', () => {
    // 118000 is 1,18,000 in India — not 118,000.
    expect(money(118000)).toBe('₹1,18,000');
    expect(money(12500000)).toBe('₹1,25,00,000');
  });

  it('rounds to whole rupees', () => {
    expect(money(1234.6)).toBe('₹1,235');
  });

  it('returns ₹0 for junk rather than ₹NaN', () => {
    expect(money(NaN)).toBe('₹0');
    expect(money(Infinity)).toBe('₹0');
  });
});

describe('moneyShort', () => {
  it('uses lakh and crore above their thresholds', () => {
    expect(moneyShort(118000)).toBe('₹1.18L');
    expect(moneyShort(12500000)).toBe('₹1.25Cr');
  });

  it('uses K below a lakh', () => {
    expect(moneyShort(45820)).toBe('₹45.82K');
    expect(moneyShort(15000)).toBe('₹15K');
  });

  it('leaves small amounts alone', () => {
    expect(moneyShort(999)).toBe('₹999');
    expect(moneyShort(0)).toBe('₹0');
  });

  it('keeps the sign on negatives', () => {
    expect(moneyShort(-5000)).toBe('-₹5K');
  });

  it('drops trailing zeros rather than showing ₹15.00K', () => {
    expect(moneyShort(15000)).toBe('₹15K');
    expect(moneyShort(1500000)).toBe('₹15L');
  });
});

describe('parseMoney', () => {
  it('strips symbols and separators', () => {
    expect(parseMoney('₹1,18,000')).toBe(118000);
    expect(parseMoney('  35000 ')).toBe(35000);
  });

  it('understands the units it prints, so round-trips hold', () => {
    expect(parseMoney('₹1.18L')).toBe(118000);
    expect(parseMoney('₹1.25Cr')).toBe(12500000);
    expect(parseMoney('₹15K')).toBe(15000);
  });

  it('returns 0 for junk', () => {
    expect(parseMoney('')).toBe(0);
    expect(parseMoney('abc')).toBe(0);
  });
});

describe('minor units', () => {
  it('converts rupees to paise and back', () => {
    expect(toMinor(5000)).toBe(500000);
    expect(fromMinor(500000)).toBe(5000);
  });

  it('keeps paise that a float would lose', () => {
    expect(toMinor(1234.56)).toBe(123456);
    expect(fromMinor(123456)).toBe(1234.56);
  });

  it('rounds rather than truncating fractional paise', () => {
    expect(toMinor(0.005)).toBe(1);
    expect(toMinor(0.004)).toBe(0);
  });

  it('round-trips the amounts the app actually sends', () => {
    for (const r of [100, 500, 5000, 118000, 12500000]) {
      expect(fromMinor(toMinor(r))).toBe(r);
    }
  });

  it('returns 0 for junk rather than NaN', () => {
    expect(toMinor(NaN)).toBe(0);
    expect(fromMinor(Infinity)).toBe(0);
  });
});
