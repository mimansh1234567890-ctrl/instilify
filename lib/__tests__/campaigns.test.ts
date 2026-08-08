import { formatBudget } from '../campaigns';

describe('formatBudget', () => {
  it('abbreviates thousands in rupees', () => {
    expect(formatBudget('15000')).toBe('₹15K');
    expect(formatBudget('28000')).toBe('₹28K');
  });

  it('keeps decimals for non-round thousands', () => {
    expect(formatBudget('12500')).toBe('₹12.5K');
  });

  it('leaves sub-thousand amounts unabbreviated', () => {
    expect(formatBudget('800')).toBe('₹800');
    expect(formatBudget('1')).toBe('₹1');
  });

  it('uses Indian units above a lakh', () => {
    // K/M reads as foreign to this audience; lakh and crore do not.
    expect(formatBudget('118000')).toBe('₹1.18L');
    expect(formatBudget('12500000')).toBe('₹1.25Cr');
  });

  it('strips symbols and separators the user may type', () => {
    expect(formatBudget('₹15,000')).toBe('₹15K');
    expect(formatBudget('  35000  ')).toBe('₹35K');
  });

  it('falls back to ₹0 for junk instead of NaN', () => {
    expect(formatBudget('')).toBe('₹0');
    expect(formatBudget('abc')).toBe('₹0');
    expect(formatBudget('0')).toBe('₹0');
  });

  it('handles the 1000 boundary', () => {
    expect(formatBudget('999')).toBe('₹999');
    expect(formatBudget('1000')).toBe('₹1K');
  });
});
