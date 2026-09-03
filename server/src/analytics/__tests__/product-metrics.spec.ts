import { productMetrics, type MetricsInput } from '../product-metrics';

const input = (over: Partial<MetricsInput> = {}): MetricsInput => ({
  filled: [],
  stillOpen: 0,
  matchHours: [],
  unmatched: 0,
  brands: { signedUp: 0, activated: 0 },
  creators: { signedUp: 0, activated: 0 },
  matchClockStartsAtCreation: false,
  ...over,
});

describe('fill rate', () => {
  it('is null over no closed campaigns, not zero', () => {
    // "0% fill rate" over a product nobody has used is a lie, and it is the
    // kind of lie that ends up in a deck.
    const m = productMetrics(input());
    expect(m.fillRate.value).toBeNull();
    expect(m.fillRate.of).toBe(0);
    expect(m.fillRate.reason).toMatch(/nothing has had a chance/i);
  });

  it('weights by campaign size rather than averaging percentages', () => {
    // A campaign that wanted 20 and got 2 is a bigger failure than one that
    // wanted 1 and got 0. Averaging the rates (10% and 0%) says 5%; weighting
    // by slots says 2 of 21.
    const m = productMetrics(input({ filled: [{ wanted: 20, got: 2 }, { wanted: 1, got: 0 }] }));
    expect(m.fillRate.value).toBeCloseTo(2 / 21, 3);
    expect(m.fillRate.of).toBe(21);
  });

  it('does not let an over-filled campaign hide an under-filled one', () => {
    // Capped at `wanted`: 12 of 10 plus 0 of 10 must not read as 60%.
    const m = productMetrics(input({ filled: [{ wanted: 10, got: 12 }, { wanted: 10, got: 0 }] }));
    expect(m.fillRate.value).toBe(0.5);
  });

  it('counts campaigns that filled every slot separately', () => {
    const m = productMetrics(input({
      filled: [{ wanted: 5, got: 5 }, { wanted: 5, got: 4 }, { wanted: 5, got: 5 }],
    }));
    expect(m.fullyFilled.value).toBeCloseTo(2 / 3, 3);
    expect(m.fullyFilled.of).toBe(3);
  });

  it('says how many campaigns are excluded for still being open', () => {
    const m = productMetrics(input({ filled: [{ wanted: 5, got: 5 }], stillOpen: 7 }));
    expect(m.caveats.join(' ')).toMatch(/7 campaigns are still open/);
  });

  it('warns that a rate over a handful of campaigns is not a rate', () => {
    const m = productMetrics(input({ filled: [{ wanted: 5, got: 5 }] }));
    expect(m.caveats.join(' ')).toMatch(/not a rate/);
  });

  it('stops warning once there is enough to average', () => {
    const many = Array.from({ length: 12 }, () => ({ wanted: 5, got: 4 }));
    expect(productMetrics(input({ filled: many })).caveats.join(' ')).not.toMatch(/not a rate/);
  });
});

describe('time to first match', () => {
  it('needs more than a couple before it says anything', () => {
    const m = productMetrics(input({ matchHours: [4, 9] }));
    expect(m.timeToFirstMatch.medianHours).toBeNull();
    expect(m.timeToFirstMatch.reason).toMatch(/Only 2 matched/);
  });

  it('reports the median, so one abandoned campaign does not define the wait', () => {
    const m = productMetrics(input({ matchHours: [2, 3, 4, 5, 900] }));
    expect(m.timeToFirstMatch.medianHours).toBe(4);
  });

  it('says so when the clock started at creation rather than publication', () => {
    // Nothing writes `Campaign.publishedAt`, so the wait includes however long
    // a brief sat in draft. The figure reads worse than the truth, which is
    // the safe direction — but only if somebody is told.
    const m = productMetrics(input({ matchHours: [2, 3, 4], matchClockStartsAtCreation: true }));
    expect(m.caveats.join(' ')).toMatch(/measured from when the campaign was created/);
  });

  it('does not mention the clock when there is nothing to measure', () => {
    const m = productMetrics(input({ matchClockStartsAtCreation: true }));
    expect(m.caveats.join(' ')).not.toMatch(/measured from/);
  });

  it('says when campaigns that matched nobody are absent from it', () => {
    // Otherwise the median is the wait for campaigns that worked, presented as
    // the wait — which is the flattering reading.
    const m = productMetrics(input({ matchHours: [2, 3, 4], unmatched: 5 }));
    expect(m.caveats.join(' ')).toMatch(/5 published campaigns have matched nobody/);
  });
});

describe('activation', () => {
  it('is null before anybody has signed up', () => {
    const m = productMetrics(input());
    expect(m.brandActivation.value).toBeNull();
    expect(m.creatorActivation.value).toBeNull();
  });

  it('reports a genuine zero rather than hiding it', () => {
    // Null means unknown. A hundred brands and nobody funding is known, and
    // it is the single most important thing this file can say.
    const m = productMetrics(input({ brands: { signedUp: 100, activated: 0 } }));
    expect(m.brandActivation.value).toBe(0);
    expect(m.brandActivation.of).toBe(100);
    expect(m.brandActivation.reason).toBeNull();
  });

  it('carries the denominator so a rate over three cannot pass as a trend', () => {
    const m = productMetrics(input({ creators: { signedUp: 3, activated: 2 } }));
    expect(m.creatorActivation.value).toBeCloseTo(0.667, 3);
    expect(m.creatorActivation.of).toBe(3);
  });
});

describe('a brand-new platform', () => {
  it('answers every question with "not yet" and no number', () => {
    // The state Instilify is actually in. Nothing here may invent a figure to
    // fill a dashboard.
    const m = productMetrics(input());
    expect(m.fillRate.value).toBeNull();
    expect(m.fullyFilled.value).toBeNull();
    expect(m.timeToFirstMatch.medianHours).toBeNull();
    expect(m.brandActivation.value).toBeNull();
    expect(m.creatorActivation.value).toBeNull();
    expect(m.caveats).toEqual([]);
  });
});
