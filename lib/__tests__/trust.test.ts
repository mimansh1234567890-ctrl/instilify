import {
  formatHours, identityLine, paymentView, rateBasis, rateView, reviewsView, showsNewNotice,
} from '../trust';

/**
 * The rules that decide what a creator is told about a brand.
 *
 * These are not display details. A creator reads this screen to decide whether
 * to lock up two weeks of their life and be paid afterwards, and the failure
 * mode that matters is not an ugly layout — it is a brand looking safer than
 * the data says. Every test below is really the same test: does an absence of
 * evidence ever render as evidence of good behaviour?
 */

const fs = jest.requireActual<{ readFileSync(p: string, encoding: string): string }>('fs');
const source = (f: string) => fs.readFileSync(f, 'utf8');

describe('formatHours', () => {
  it('uses hours below a day', () => {
    expect(formatHours(3)).toBe('3 hours');
    expect(formatHours(1)).toBe('1 hour');
  });

  it('does not claim precision it does not have', () => {
    // A median of nine payments is not accurate to six minutes.
    expect(formatHours(223)).toBe('9 days');
  });

  it('keeps one decimal where it changes the answer', () => {
    expect(formatHours(36)).toBe('1.5 days');
  });

  it('says under an hour rather than rounding to zero', () => {
    // "0 hours" would read as instant, which is a claim nobody made.
    expect(formatHours(0.4)).toBe('under an hour');
  });

  it('refuses nonsense rather than rendering it', () => {
    expect(formatHours(Number.NaN)).toBe('unknown');
    expect(formatHours(-5)).toBe('unknown');
  });
});

describe('how quickly they pay', () => {
  it('reports the server’s own summary when it is known', () => {
    const v = paymentView({
      known: true, payments: 9, medianHours: 20, slowestHours: 96,
      summary: 'Usually pays within a day of approving work',
    });
    expect(v.known).toBe(true);
    expect(v.headline).toBe('Usually pays within a day of approving work');
  });

  it('shows the slowest beside the median, so a good middle cannot hide a tail', () => {
    const v = paymentView({
      known: true, payments: 9, medianHours: 20, slowestHours: 96, summary: 'x',
    });
    expect(v.known && v.detail).toContain('4 days');
    expect(v.known && v.detail).toContain('across 9 payments');
  });

  it('says they have never paid anyone, rather than saying nothing', () => {
    const v = paymentView({ known: false, payments: 0, reason: 'no-payments' });
    expect(v.headline).toMatch(/have not paid anyone/i);
  });

  it('distinguishes “never” from “not yet a pattern”', () => {
    // A brand with four payments is not the same as one with none, and a
    // creator deciding whether to work first deserves to know which.
    const none = paymentView({ known: false, payments: 0, reason: 'no-payments' });
    const few = paymentView({ known: false, payments: 4, reason: 'not-enough-payments' });
    expect(none.headline).not.toBe(few.headline);
    expect(few.headline).toMatch(/Only 4 payments/);
  });

  it('never invents a speed for a brand with no history', () => {
    const v = paymentView({ known: false, payments: 0, reason: 'no-payments' });
    expect(v.headline).not.toMatch(/fast|quick|within|prompt/i);
  });
});

describe('how deals end', () => {
  it('shows the percentage when the server says it is knowable', () => {
    expect(rateView({ known: true, percent: 12.5, of: 40 })).toBe('12.5%');
    expect(rateBasis({ known: true, percent: 12.5, of: 40 })).toBe('of 40');
  });

  /**
   * The single most important assertion in this file.
   *
   * An unknown ratio rendered as 0% hands a brand a clean record the data does
   * not support, on the exact screen someone uses to decide whether to trust
   * them. It must be words, and the words must not read as good news.
   */
  it('NEVER renders an unknown ratio as zero', () => {
    const unknown = rateView({ known: false });
    expect(unknown).not.toMatch(/0/);
    expect(unknown).not.toMatch(/%/);
    expect(unknown).toBe('Not enough deals');
  });

  it('gives no denominator for an unknown ratio', () => {
    expect(rateBasis({ known: false })).toBeNull();
  });

  it('shows a real zero when the server actually computed one', () => {
    // Zero disputes across forty deals is a genuine, earned fact.
    expect(rateView({ known: true, percent: 0, of: 40 })).toBe('0%');
  });
});

describe('what creators said', () => {
  it('averages only once the server says it may', () => {
    const v = reviewsView({ known: true, count: 8, average: 4.25 });
    expect(v.headline).toBe('4.3 out of 5');
    expect(v.known && v.detail).toBe('From 8 creators who worked with them.');
  });

  it('says nobody has reviewed them, rather than showing a blank', () => {
    expect(reviewsView({ known: false, count: 0 }).headline).toMatch(/No creator has reviewed/i);
  });

  it('does not average two opinions into a reputation', () => {
    const v = reviewsView({ known: false, count: 2 });
    expect(v.headline).toMatch(/Only 2 reviews/);
    expect(v.headline).not.toMatch(/out of 5/);
  });
});

describe('identity line', () => {
  it('joins industry and joining year', () => {
    expect(identityLine({ industry: 'Fashion', memberSince: '2024-03-02T00:00:00.000Z' }))
      .toBe('Fashion · on Instilify since 2024');
  });

  it('leaves no stray separator when industry is missing', () => {
    // A dangling "·" makes a profile look broken at the moment someone is
    // deciding whether to trust it.
    expect(identityLine({ industry: null, memberSince: '2024-03-02T00:00:00.000Z' }))
      .toBe('on Instilify since 2024');
    expect(identityLine({ industry: null, memberSince: '2024-03-02T00:00:00.000Z' }))
      .not.toContain('·');
  });

  it('drops an unusable date rather than printing NaN', () => {
    expect(identityLine({ industry: 'Beauty', memberSince: 'not-a-date' })).toBe('Beauty');
  });
});

describe('the new-brand notice', () => {
  it('shows when the server calls them new and gives a reason', () => {
    expect(showsNewNotice({ standing: 'new', note: 'New to Instilify — no completed deals yet' }))
      .toBe(true);
  });

  it('does not show for an established brand', () => {
    expect(showsNewNotice({ standing: 'established', note: null })).toBe(false);
  });

  it('does not show an empty notice', () => {
    expect(showsNewNotice({ standing: 'new', note: null })).toBe(false);
  });
});

/**
 * Properties of the screens themselves.
 *
 * Source assertions are the wrong tool for behaviour and the right one for
 * absence: "this file must not contain a hardcoded follower count" is a fact
 * about the file. Each of these corresponds to something that was actually
 * shipped and had to be removed.
 */
describe('the screens do not fabricate', () => {
  const brandDetail = source('app/brand-detail.tsx');
  const mediaKit = source('app/media-kit.tsx');
  const campaignDetail = source('app/campaign-detail.tsx');

  it('brand-detail reads the server and nothing else', () => {
    expect(brandDetail).toContain('api.brandTrust');
    // The screen it replaced rendered invented figures with no request at all.
    expect(brandDetail).not.toMatch(/rating:\s*[0-9]/);
    expect(brandDetail).not.toMatch(/campaigns:\s*[0-9]/);
  });

  it('brand-detail has a loading, error and retry path', () => {
    expect(brandDetail).toContain('ActivityIndicator');
    expect(brandDetail).toMatch(/setError/);
    expect(brandDetail).toMatch(/Try again/);
  });

  it('brand-detail shows the server’s own basis rather than hiding it', () => {
    expect(brandDetail).toContain('basis.payment');
    expect(brandDetail).toContain('basis.rates');
    expect(brandDetail).toContain('basis.reviews');
    expect(brandDetail).toContain('withheld');
  });

  it('media-kit claims no audience it cannot see', () => {
    // It shipped live with 1.2M followers, 4.8% engagement and a client list
    // naming real companies, behind no network request whatsoever.
    for (const claim of [/1\.2M/, /4\.8%/, /350K/, /180K/, /followers:\s*'/, /engagement:\s*'/]) {
      expect(mediaKit).not.toMatch(claim);
    }
  });

  it('media-kit asserts no commercial relationship with anyone', () => {
    // The worst of it was not a wrong number: it listed Nike, Zara, L'Oréal and
    // Samsung as this creator's past clients.
    expect(mediaKit).not.toMatch(/pastBrands/);
    for (const brand of ['Zara', 'Sephora', 'Adidas']) {
      expect(mediaKit).not.toContain(brand);
    }
  });

  it('media-kit points at the record that is real', () => {
    expect(mediaKit).toContain("'/proof'");
  });

  it('campaign-detail links to the brand only when there is a brand to link to', () => {
    // A chevron that navigates nowhere is worse than no chevron.
    expect(campaignDetail).toContain('remote?.brand?.id');
    expect(campaignDetail).toContain("'/brand-detail'");
  });
});
