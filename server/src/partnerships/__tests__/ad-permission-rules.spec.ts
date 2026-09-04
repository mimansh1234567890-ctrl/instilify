import { AdPermissionPlatform, AdPermissionStatus } from '@prisma/client';

import {
  MAX_DURATION_DAYS,
  effectiveStatus,
  expiryFor,
  isLive,
  mayDecide,
  mayReadCode,
  mayRequest,
  revocationNotice,
} from '../ad-permission-rules';

const NOW = new Date('2026-09-04T12:00:00Z');

describe('asking for permission', () => {
  it('allows a Meta request for the handle generally', () => {
    // Meta supports a handle-wide grant, so no post is needed.
    expect(mayRequest(AdPermissionPlatform.INSTAGRAM, null, 30)).toEqual({ ok: true });
    expect(mayRequest(AdPermissionPlatform.FACEBOOK, null, 30)).toEqual({ ok: true });
  });

  it('refuses a TikTok request with no post', () => {
    // Spark Ads authorisation is issued per post. A request the creator could
    // not fulfil is worse than no request — they wait for an answer that
    // cannot come.
    const v = mayRequest(AdPermissionPlatform.TIKTOK, null, 30);
    expect(v.ok).toBe(false);
    expect(v).toHaveProperty('reason', expect.stringMatching(/one post at a time/));
  });

  it('allows a TikTok request against a post', () => {
    expect(mayRequest(AdPermissionPlatform.TIKTOK, 'content-1', 14)).toEqual({ ok: true });
  });

  describe('the term', () => {
    it('refuses a fraction of a day', () => {
      expect(mayRequest(AdPermissionPlatform.INSTAGRAM, null, 7.5).ok).toBe(false);
    });

    it('refuses zero and negative', () => {
      expect(mayRequest(AdPermissionPlatform.INSTAGRAM, null, 0).ok).toBe(false);
      expect(mayRequest(AdPermissionPlatform.INSTAGRAM, null, -1).ok).toBe(false);
    });

    it('refuses an unbounded grant dressed up as a long one', () => {
      // A grant nobody remembers giving is the failure this ceiling exists for.
      expect(mayRequest(AdPermissionPlatform.INSTAGRAM, null, MAX_DURATION_DAYS + 1).ok).toBe(false);
      expect(mayRequest(AdPermissionPlatform.INSTAGRAM, null, MAX_DURATION_DAYS).ok).toBe(true);
    });
  });
});

describe('answering', () => {
  it('is open only while the request is outstanding', () => {
    expect(mayDecide(AdPermissionStatus.REQUESTED)).toEqual({ ok: true });
  });

  it('refuses to re-answer a revoked grant, and says the brand must ask again', () => {
    // Re-answering would re-grant something the creator withdrew — their
    // decision overwritten rather than made.
    const v = mayDecide(AdPermissionStatus.REVOKED);
    expect(v.ok).toBe(false);
    expect(v).toHaveProperty('reason', expect.stringMatching(/ask again/));
  });

  it.each([
    AdPermissionStatus.GRANTED,
    AdPermissionStatus.DECLINED,
    AdPermissionStatus.EXPIRED,
  ])('refuses to re-answer a %s request', (status) => {
    expect(mayDecide(status).ok).toBe(false);
  });
});

describe('the term of a grant', () => {
  it('ends the agreed number of days after granting', () => {
    expect(expiryFor(NOW, 30).toISOString()).toBe('2026-10-04T12:00:00.000Z');
  });

  it('crosses a month boundary without rolling forward', () => {
    // `setUTCDate` on the 31st is the overflow bug this codebase has already
    // been bitten by once, in monthly revenue. Adding days rather than months
    // has no such hole, and this pins it.
    expect(expiryFor(new Date('2026-01-31T00:00:00Z'), 30).toISOString()).toBe(
      '2026-03-02T00:00:00.000Z',
    );
  });
});

describe('what the brand may actually do', () => {
  const soon = new Date('2026-09-10T12:00:00Z');
  const past = new Date('2026-09-01T12:00:00Z');

  it('reads an expired grant as expired even before anything sweeps the row', () => {
    // A brand reading GRANTED off a stale row would believe it had permission
    // it does not.
    expect(effectiveStatus(AdPermissionStatus.GRANTED, past, NOW)).toBe(
      AdPermissionStatus.EXPIRED,
    );
    expect(effectiveStatus(AdPermissionStatus.GRANTED, soon, NOW)).toBe(
      AdPermissionStatus.GRANTED,
    );
  });

  it('treats the expiry moment itself as over', () => {
    expect(effectiveStatus(AdPermissionStatus.GRANTED, NOW, NOW)).toBe(AdPermissionStatus.EXPIRED);
  });

  it('does not resurrect a revoked or declined grant by its date', () => {
    for (const status of [AdPermissionStatus.REVOKED, AdPermissionStatus.DECLINED]) {
      expect(effectiveStatus(status, soon, NOW)).toBe(status);
    }
  });

  it('is live only while granted and unexpired', () => {
    expect(isLive(AdPermissionStatus.GRANTED, soon, NOW)).toBe(true);
    expect(isLive(AdPermissionStatus.GRANTED, past, NOW)).toBe(false);
    expect(isLive(AdPermissionStatus.REVOKED, soon, NOW)).toBe(false);
  });

  describe('reading the code back', () => {
    it('is for the brand it was granted to, and nobody else', () => {
      // The code lets somebody spend money in a creator's name. Even the
      // creator does not read it back here — they already have it on the
      // platform that issued it.
      expect(mayReadCode('brand-1', 'brand-1', AdPermissionStatus.GRANTED, soon, NOW)).toBe(true);
      expect(mayReadCode('creator-1', 'brand-1', AdPermissionStatus.GRANTED, soon, NOW)).toBe(false);
      expect(mayReadCode('stranger', 'brand-1', AdPermissionStatus.GRANTED, soon, NOW)).toBe(false);
    });

    it('stops the moment the grant stops', () => {
      expect(mayReadCode('brand-1', 'brand-1', AdPermissionStatus.GRANTED, past, NOW)).toBe(false);
      expect(mayReadCode('brand-1', 'brand-1', AdPermissionStatus.REVOKED, soon, NOW)).toBe(false);
    });
  });
});

describe('revoking', () => {
  /**
   * The sentence the whole feature turns on.
   *
   * Instilify records a revocation and cannot enforce one: the code was issued
   * by the creator's own account and only that account can withdraw it. A
   * product that greys out a row and says nothing has told the creator they
   * are protected when they are not.
   */
  it('says plainly that we cannot cancel the code', () => {
    const notice = revocationNotice(AdPermissionPlatform.INSTAGRAM);
    expect(notice).toMatch(/cannot cancel the code for you/i);
    expect(notice).toMatch(/only you can/i);
    expect(notice).toMatch(/can keep running ads/i);
  });

  it('says where to go, per platform', () => {
    // "Revoke it yourself" without saying where is the same failure one step
    // later.
    expect(revocationNotice(AdPermissionPlatform.TIKTOK)).toMatch(/Creator Tools → Spark Ads/);
    expect(revocationNotice(AdPermissionPlatform.INSTAGRAM)).toMatch(/Meta Business Suite/);
    expect(revocationNotice(AdPermissionPlatform.FACEBOOK)).toMatch(/Meta Business Suite/);
  });

  it('never claims the permission has been cancelled', () => {
    for (const platform of Object.values(AdPermissionPlatform)) {
      const notice = revocationNotice(platform);
      expect(notice).not.toMatch(/has been cancelled|is now cancelled|no longer has access/i);
    }
  });
});
