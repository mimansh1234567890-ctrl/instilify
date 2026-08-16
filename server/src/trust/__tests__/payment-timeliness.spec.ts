import { MIN_PAYMENTS, paymentTimeliness, rate } from '../payment-timeliness';

/**
 * The metric that decides whether a creator accepts work from a brand.
 *
 * Most of these assert what it refuses to say. A trust signal that overstates
 * itself is worse than a missing one: a creator who takes a job on the strength
 * of "pays on time" and then waits three weeks has been misled by us, not by
 * the brand.
 */

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const observation = (gapHours: number) => ({
  approvedAt: hoursAgo(gapHours + 1),
  paidAt: hoursAgo(1),
});

describe('when there is not enough to say', () => {
  it('says nothing at all with no payments', () => {
    const result = paymentTimeliness([]);
    expect(result).toEqual({ known: false, payments: 0, reason: 'no-payments' });
  });

  it('refuses to publish a median from one payment', () => {
    // "100% on time, based on one deal" is the shape of every misleading
    // marketplace statistic.
    const result = paymentTimeliness([observation(2)]);
    expect(result.known).toBe(false);
  });

  it('still refuses one short of the threshold', () => {
    const four = Array.from({ length: MIN_PAYMENTS - 1 }, () => observation(2));
    expect(paymentTimeliness(four).known).toBe(false);
  });

  it('never turns missing data into a good signal', () => {
    // The failure mode this guards: absence rendering as a clean record.
    const result = paymentTimeliness([]);
    expect(result).not.toHaveProperty('medianHours');
    expect(result).not.toHaveProperty('summary');
  });

  it('reports the count it does have, so the profile can say why', () => {
    const result = paymentTimeliness([observation(2), observation(3)]);
    expect(result.payments).toBe(2);
  });
});

describe('when there is enough', () => {
  const five = (...gaps: number[]) => gaps.map(observation);

  it('reports the median, not the mean', () => {
    // One payment that sat over a holiday must not misrepresent a brand who is
    // otherwise prompt. Mean here would be 88.4; median is 4.
    const result = paymentTimeliness(five(2, 3, 4, 5, 428));
    expect(result.known).toBe(true);
    if (result.known) expect(result.medianHours).toBe(4);
  });

  it('shows the slowest too, so a good median cannot hide a tail', () => {
    const result = paymentTimeliness(five(2, 3, 4, 5, 428));
    if (result.known) expect(result.slowestHours).toBe(428);
  });

  it('describes a day in words a person reads', () => {
    const result = paymentTimeliness(five(2, 3, 4, 5, 6));
    if (result.known) expect(result.summary).toMatch(/within a day/i);
  });

  it('does not call two weeks prompt', () => {
    const result = paymentTimeliness(five(300, 320, 340, 360, 380));
    if (result.known) expect(result.summary).toMatch(/over two weeks|within two weeks/i);
  });

  it('counts exactly the observations it used', () => {
    const result = paymentTimeliness(five(1, 2, 3, 4, 5));
    expect(result.payments).toBe(5);
  });
});

describe('impossible intervals', () => {
  it('drops a payment recorded before its own approval', () => {
    // Clock disagreement, not a brand paying early. Clamping it to zero would
    // flatter them with a number that never happened.
    const backwards = { approvedAt: hoursAgo(1), paidAt: hoursAgo(5) };
    const result = paymentTimeliness([backwards, ...Array.from({ length: 5 }, () => observation(10))]);
    expect(result.payments).toBe(5);
  });

  it('falls below the threshold if dropping them leaves too few', () => {
    const backwards = { approvedAt: hoursAgo(1), paidAt: hoursAgo(5) };
    expect(paymentTimeliness([backwards]).known).toBe(false);
  });
});

describe('rate()', () => {
  it('says nothing when the denominator cannot carry a ratio', () => {
    // Two out of three and two out of two hundred are different facts wearing
    // the same shape.
    expect(rate(2, 3, 10)).toEqual({ known: false });
  });

  it('reports a percentage once there is enough', () => {
    expect(rate(2, 20, 10)).toEqual({ known: true, percent: 10, of: 20 });
  });

  it('never reports a clean record a brand has not earned', () => {
    // Zero disputes out of one deal is not a dispute-free brand.
    expect(rate(0, 1, 10)).toEqual({ known: false });
  });

  it('carries the denominator, so the number can be judged', () => {
    const result = rate(1, 50, 10);
    if (result.known) expect(result.of).toBe(50);
  });
});
