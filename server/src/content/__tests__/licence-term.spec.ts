import { LicenceScope } from '@prisma/client';

import { licenceTerm, mayBePerpetual } from '../licence-rules';

/**
 * A perpetual right to advertise as somebody, acquired by leaving a field blank.
 *
 * `ContentLicence.durationDays` is nullable and null has always meant
 * perpetual. `addLicence` checked only that a term, if given, was positive — so
 * a `WHITELIST` licence recorded without one granted the brand the right to run
 * ads from the creator's handle with no date at which it stops. The creator
 * cannot take those down: they live in an ad account the creator never sees.
 *
 * Competitor research is what surfaced it. Insense, which has the most
 * developed rights model of the platforms surveyed, keeps paid-media usage on
 * its own clock and falls back to thirty days when a brief is silent. This
 * codebase already models the scopes separately, which is the harder half; what
 * was missing was that the paid ones cannot be open-ended.
 *
 * Refused rather than defaulted, deliberately — see the module comment.
 */

describe('which scopes may stand without an end date', () => {
  it('lets a buyout be perpetual, because that is what a buyout is', () => {
    expect(mayBePerpetual(LicenceScope.BUYOUT)).toBe(true);
    expect(licenceTerm(LicenceScope.BUYOUT, null)).toEqual({ ok: true });
  });

  it('lets an organic licence be perpetual, because the post is the creator’s own', () => {
    expect(mayBePerpetual(LicenceScope.ORGANIC)).toBe(true);
    expect(licenceTerm(LicenceScope.ORGANIC, undefined)).toEqual({ ok: true });
  });

  it.each([LicenceScope.BOOST, LicenceScope.WHITELIST])(
    'refuses %s without a term, because it is advertising',
    (scope) => {
      expect(mayBePerpetual(scope)).toBe(false);

      const verdict = licenceTerm(scope, null);
      expect(verdict.ok).toBe(false);
      // The message has to say what to do instead, or it is just a refusal.
      expect(verdict).toHaveProperty('reason', expect.stringMatching(/end date/i));
      expect(verdict).toHaveProperty('reason', expect.stringMatching(/BUYOUT/));
    },
  );

  it.each([LicenceScope.BOOST, LicenceScope.WHITELIST])(
    'takes %s with a term, which is the ordinary case',
    (scope) => {
      expect(licenceTerm(scope, 30)).toEqual({ ok: true });
      expect(licenceTerm(scope, 1)).toEqual({ ok: true });
    },
  );

  it('refuses a term that ends before it starts, whatever the scope', () => {
    for (const scope of Object.values(LicenceScope)) {
      expect(licenceTerm(scope, 0).ok).toBe(false);
      expect(licenceTerm(scope, -1).ok).toBe(false);
    }
  });

  it('does not ban perpetual paid rights, it bans acquiring them silently', () => {
    // A brand that genuinely negotiated them records a BUYOUT, which says so.
    expect(licenceTerm(LicenceScope.BUYOUT, null)).toEqual({ ok: true });
    expect(licenceTerm(LicenceScope.WHITELIST, null).ok).toBe(false);
  });
});
