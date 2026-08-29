import { holdingLine } from '../escrowHolding';

describe('holdingLine', () => {
  it('does not call an unpaid escrow held money', () => {
    const line = holdingLine('PENDING_PAYMENT', 570000, 0);

    // The badge beside this says "Awaiting payment". Nothing has been received.
    expect(line).not.toMatch(/still held/);
    expect(line).toBe('₹5,700 once the payment arrives');
  });

  it('reports what a released escrow paid, not the zero left behind', () => {
    // heldMinor is creatorAmount - releasedAmount, which is zero once paid out.
    expect(holdingLine('RELEASED', 0, 142500)).toBe('₹1,425 released');
  });

  it('names both halves of a part-released escrow', () => {
    expect(holdingLine('PARTIAL_RELEASE', 100000, 42500)).toBe('₹425 released, ₹1,000 still held');
  });

  it('says money went back on a refund', () => {
    expect(holdingLine('REFUNDED', 0, 150000)).toBe('₹1,500 returned to the brand');
  });

  it('still calls funded money held', () => {
    expect(holdingLine('FUNDED', 142500, 0)).toBe('₹1,425 still held');
  });

  it('lets an open dispute speak first', () => {
    expect(holdingLine('FUNDED', 142500, 0, 'dispute-1')).toBe('Dispute open');
  });
});
