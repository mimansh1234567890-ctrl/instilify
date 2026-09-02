import { checkAward, toPaise } from '../disputeAward';

/**
 * The server refuses an award that does not dispose of exactly what is held.
 * This is the arithmetic that tells an operator before they send it, so the
 * failure mode it guards is someone sending the wrong amount to a real person.
 */

describe('toPaise', () => {
  it.each([
    ['1000', 100000],
    ['1000.5', 100050],
    ['1000.50', 100050],
    ['0.01', 1],
    ['0', 0],
    ['', 0],
    ['.5', 50],
  ])('reads %s as %d paise', (input, expected) => {
    expect(toPaise(input)).toBe(expected);
  });

  it('is exact where multiplying a float is not', () => {
    // The whole reason this parses the string: a paisa out is the difference
    // between an award the server takes and one it refuses.
    for (const r of ['12.35', '8.15', '1.05', '2.55', '104.35']) {
      expect(toPaise(r)).toBe(Math.round(Number(r) * 100));
    }
    expect(toPaise('9007199.99')).toBe(900719999);
  });

  it.each(['abc', '1.234', '1,000', '-5', '1e3'])('refuses %s', (bad) => {
    expect(Number.isNaN(toPaise(bad))).toBe(true);
  });
});

describe('checkAward', () => {
  const held = 100000; // ₹1,000

  it('accepts a split that adds up exactly', () => {
    const r = checkAward({ heldMinor: held, toCreator: '600', toBrand: '400' });
    expect(r.balances).toBe(true);
    expect(r.assignedMinor).toBe(held);
    expect(r.message).toBe('Adds up exactly.');
  });

  it('accepts the whole amount going one way', () => {
    expect(checkAward({ heldMinor: held, toCreator: '1000', toBrand: '0' }).balances).toBe(true);
    expect(checkAward({ heldMinor: held, toCreator: '', toBrand: '1000' }).balances).toBe(true);
  });

  it('says how much is still unassigned rather than only refusing', () => {
    const r = checkAward({ heldMinor: held, toCreator: '600', toBrand: '300' });
    expect(r.balances).toBe(false);
    expect(r.remainderMinor).toBe(10000);
    expect(r.message).toContain('₹100');
    expect(r.message).toContain('unassigned');
  });

  it('says when the split is larger than what is held', () => {
    const r = checkAward({ heldMinor: held, toCreator: '900', toBrand: '400' });
    expect(r.remainderMinor).toBe(-30000);
    expect(r.message).toContain('₹300');
    expect(r.message).toContain('more than is held');
  });

  it('balances to the paisa, not to the rupee', () => {
    // ₹1,000.01 held, split 500.00 / 500.01.
    const r = checkAward({ heldMinor: 100001, toCreator: '500', toBrand: '500.01' });
    expect(r.balances).toBe(true);
  });

  it('does not call a one-paisa shortfall exact', () => {
    const r = checkAward({ heldMinor: 100001, toCreator: '500', toBrand: '500' });
    expect(r.balances).toBe(false);
    expect(r.remainderMinor).toBe(1);
  });

  it('refuses to compute on input that is not an amount', () => {
    const r = checkAward({ heldMinor: held, toCreator: 'six hundred', toBrand: '400' });
    expect(r.balances).toBe(false);
    expect(r.message).toContain('two decimal places');
  });

  it('never reports balanced when nothing is held and something is assigned', () => {
    expect(checkAward({ heldMinor: 0, toCreator: '1', toBrand: '0' }).balances).toBe(false);
    expect(checkAward({ heldMinor: 0, toCreator: '0', toBrand: '0' }).balances).toBe(true);
  });
});
