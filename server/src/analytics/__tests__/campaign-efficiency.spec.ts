import { campaignEfficiency, engagementsOf } from '../campaign-efficiency';

/**
 * The failure these exist for: "CPM ₹0" on a campaign nobody has measured.
 *
 * A brand reads that as infinitely efficient. Every ratio here is nullable
 * and every null carries a reason, because the interesting cases are all the
 * ones where the denominator is missing rather than small.
 */

const base = {
  spentMinor: 100_000n, // ₹1,000
  views: 50_000n,
  engagements: 2_000n,
  measuredPosts: 1,
  unmeasuredPosts: 0,
};

describe('campaignEfficiency', () => {
  it('works out cost per thousand views', () => {
    // ₹1,000 over 50,000 views is ₹20 per thousand.
    expect(campaignEfficiency(base).cpmMinor).toBe(2_000n);
  });

  it('works out cost per engagement', () => {
    // ₹1,000 over 2,000 engagements is ₹0.50 each.
    expect(campaignEfficiency(base).cpeMinor).toBe(50n);
  });

  it('rounds to the nearest paisa rather than truncating', () => {
    // ₹10 over 3 engagements is 333.33 paise. Truncation would say 333.
    const r = campaignEfficiency({ ...base, spentMinor: 1_000n, engagements: 3n });
    expect(r.cpeMinor).toBe(333n);
    // ₹10 over 6 is 166.67, which rounds up.
    expect(campaignEfficiency({ ...base, spentMinor: 1_000n, engagements: 6n }).cpeMinor).toBe(167n);
  });

  it('stays exact on figures a float would lose', () => {
    const r = campaignEfficiency({ ...base, spentMinor: 999_999_999n, views: 7n });
    expect(r.cpmMinor).toBe(142857142714n);
  });
});

describe('when nothing has been measured', () => {
  it('returns null rather than zero, and says why', () => {
    // The whole point. Zero here reads as infinitely efficient.
    const r = campaignEfficiency({ ...base, measuredPosts: 0, unmeasuredPosts: 3 });
    expect(r.cpmMinor).toBeNull();
    expect(r.cpeMinor).toBeNull();
    expect(r.caveats.join(' ')).toContain('None of the 3 posts');
  });

  it('says nothing is published when there are no posts at all', () => {
    const r = campaignEfficiency({ ...base, measuredPosts: 0, unmeasuredPosts: 0 });
    expect(r.caveats.join(' ')).toContain('Nothing has been published');
    expect(r.coverage).toBeNull();
  });
});

describe('partial coverage', () => {
  it('says how many posts the figures actually cover', () => {
    const r = campaignEfficiency({ ...base, measuredPosts: 2, unmeasuredPosts: 5 });
    expect(r.coverage).toEqual({ measured: 2, total: 7 });
    expect(r.caveats.join(' ')).toContain('2 of 7 posts have been measured');
  });

  it('adds no such caveat when everything is measured', () => {
    const r = campaignEfficiency({ ...base, measuredPosts: 4, unmeasuredPosts: 0 });
    expect(r.caveats.join(' ')).not.toContain('have been measured');
  });
});

describe('zero denominators', () => {
  it('will not divide by zero views, and explains the gap', () => {
    const r = campaignEfficiency({ ...base, views: 0n });
    expect(r.cpmMinor).toBeNull();
    expect(r.caveats.join(' ')).toContain('recorded no views');
    // The other figure still works: one missing denominator is not both.
    expect(r.cpeMinor).toBe(50n);
  });

  it('will not divide by zero engagements', () => {
    const r = campaignEfficiency({ ...base, engagements: 0n });
    expect(r.cpeMinor).toBeNull();
    expect(r.cpmMinor).toBe(2_000n);
  });

  it('says a zero cost is arithmetic, not performance', () => {
    // A seeding campaign pays in product. "CPM ₹0" is true and misleading.
    const r = campaignEfficiency({ ...base, spentMinor: 0n });
    expect(r.cpmMinor).toBe(0n);
    expect(r.caveats.join(' ')).toContain('by arithmetic rather than by performance');
  });
});

describe('engagementsOf', () => {
  it('adds likes, comments, shares and saves', () => {
    expect(engagementsOf({ likes: 10n, comments: 4n, shares: 3n, saves: 2n })).toBe(19n);
  });

  it('leaves clicks out', () => {
    // A click measures a link, not the audience's response to the content. A
    // campaign with a tracking link would otherwise look several times more
    // engaging than the same campaign without one.
    const withClicks = { likes: 10n, comments: 4n, shares: 3n, saves: 2n, clicks: 9_000n };
    expect(engagementsOf(withClicks)).toBe(19n);
  });
});
