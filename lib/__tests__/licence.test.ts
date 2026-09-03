import {
  canRenew,
  exclusivityLine,
  licenceState,
  licenceSummary,
  SCOPE_MEANS,
  type Licence,
} from '../licence';

/**
 * The failure these guard against: rights that read as live after they ended.
 *
 * An ad still running on a licence that expired is the dispute this whole
 * model exists to prevent, and a screen that says "live" one day too long
 * causes exactly that.
 */

const NOW = new Date('2026-09-03T12:00:00Z');

const licence = (over: Partial<Licence> = {}): Licence => ({
  id: 'l1',
  scope: 'BOOST',
  territory: 'IN',
  durationDays: 30,
  startsAt: '2026-08-15T00:00:00Z',
  expiresAt: '2026-09-14T00:00:00Z',
  exclusivityDays: null,
  exclusivityScope: '',
  renewable: false,
  renewedFromId: null,
  ...over,
});

describe('licenceState', () => {
  it('is live while the term is running', () => {
    expect(licenceState(licence(), NOW)).toMatchObject({ state: 'live' });
  });

  it('is expired the moment the term ends, not the day after', () => {
    const ended = licence({ expiresAt: NOW.toISOString() });
    expect(licenceState(ended, NOW).state).toBe('expired');
  });

  it('is still live one second before the end', () => {
    const almost = licence({ expiresAt: new Date(NOW.getTime() + 1000).toISOString() });
    expect(licenceState(almost, NOW).state).toBe('live');
  });

  it('counts a part-day as a day left, so nothing reads as expired early', () => {
    // Twenty hours remaining is one day left, not zero. Rounding down puts
    // "0 days left" on a licence that is still in force.
    const soon = licence({ expiresAt: new Date(NOW.getTime() + 20 * 3600_000).toISOString() });
    expect(licenceState(soon, NOW)).toMatchObject({ state: 'live', daysLeft: 1 });
  });

  it('is not-started before anything is published, rather than live or expired', () => {
    // The clock starts at publication. Neither of the other two answers is
    // true here, and both are dangerous in opposite directions.
    const unpublished = licence({ startsAt: null, expiresAt: null });
    expect(licenceState(unpublished, NOW).state).toBe('not-started');
  });

  it('is live with no end when there is no duration', () => {
    expect(licenceState(licence({ durationDays: null, expiresAt: null }), NOW))
      .toEqual({ state: 'live', endsOn: null, daysLeft: null });
  });

  it('does not assume rights are live when the end date cannot be read', () => {
    expect(licenceState(licence({ expiresAt: 'not a date' }), NOW).state).toBe('not-started');
  });
});

describe('licenceSummary', () => {
  it('says how long is left, not just that it is live', () => {
    expect(licenceSummary(licence(), NOW)).toBe('Live in India. 11 days left.');
  });

  it('says the rights no longer apply once the term has ended', () => {
    const ended = licence({ expiresAt: '2026-08-30T00:00:00Z' });
    expect(licenceSummary(ended, NOW)).toContain('no longer apply');
  });

  it('names the territory when it is not India', () => {
    expect(licenceSummary(licence({ territory: 'Worldwide' }), NOW)).toContain('in Worldwide');
  });

  it('does not pretend a term has begun before publication', () => {
    const summary = licenceSummary(licence({ startsAt: null, expiresAt: null }), NOW);
    expect(summary).toContain('Nothing has been published yet');
  });

  it('says there is no end date rather than leaving it blank', () => {
    expect(licenceSummary(licence({ durationDays: null, expiresAt: null }), NOW))
      .toBe('Live in India, with no end date.');
  });

  it('uses the singular on the last day', () => {
    const oneLeft = licence({ expiresAt: new Date(NOW.getTime() + 3600_000).toISOString() });
    expect(licenceSummary(oneLeft, NOW)).toContain('1 day left');
  });
});

describe('canRenew', () => {
  it('refuses a term that was agreed as one-off, and says why', () => {
    const r = canRenew(licence({ renewable: false }));
    expect(r.can).toBe(false);
    expect(r.why).toContain('new agreement');
  });

  it('refuses one that has not started', () => {
    expect(canRenew(licence({ renewable: true, startsAt: null })).can).toBe(false);
  });

  it('allows a renewable term that is running', () => {
    expect(canRenew(licence({ renewable: true }))).toEqual({ can: true, why: '' });
  });

  it('allows renewing one that has already expired, which is the usual case', () => {
    // A brand renews when the term runs out, not before.
    expect(canRenew(licence({ renewable: true, expiresAt: '2026-08-01T00:00:00Z' })).can).toBe(true);
  });
});

describe('exclusivityLine', () => {
  it('is null when there is none, so no blank line is rendered', () => {
    expect(exclusivityLine(licence())).toBeNull();
  });

  it('names who the creator may not work with', () => {
    expect(exclusivityLine(licence({ exclusivityDays: 30, exclusivityScope: 'other tea brands' })))
      .toBe('The creator may not work with other tea brands for 30 days.');
  });

  it('admits when the categories were not recorded rather than implying none', () => {
    expect(exclusivityLine(licence({ exclusivityDays: 14, exclusivityScope: '' })))
      .toContain('were not recorded');
  });
});

describe('SCOPE_MEANS', () => {
  it('explains every scope the server can return', () => {
    // A scope with no explanation renders as a bare enum name, which is the
    // free-text problem this model replaced, in a new costume.
    for (const scope of ['ORGANIC', 'BOOST', 'WHITELIST', 'BUYOUT'] as const) {
      expect(SCOPE_MEANS[scope].means.length).toBeGreaterThan(20);
    }
  });

  it('says plainly that whitelisting runs ads from the creator’s own handle', () => {
    // The one a creator is most likely to agree to without realising.
    expect(SCOPE_MEANS.WHITELIST.means).toContain('creator’s own handle');
  });
});
