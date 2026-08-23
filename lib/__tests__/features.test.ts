import { disabledFeatures, FEATURE_REASONS, isEnabled } from '../features';

/**
 * The withheld-features list, checked for the one property that makes it worth
 * keeping: that it is true.
 *
 * Nothing reads this file at runtime any more — every FeatureGate was removed
 * once the endpoints behind those screens were shown to answer. What is left is
 * a record of why each thing was withheld, and a record that has drifted is
 * worse than none, because it is still believed.
 *
 * `organizations` had drifted. It was false because nothing could create an
 * organisation, so every team endpoint answered 400 to everybody. That stopped
 * being true when POST /organizations shipped, and the entry still said
 * otherwise.
 */
describe('feature record', () => {
  it('gives every feature a reason, enabled or not', () => {
    for (const [feature, reason] of Object.entries(FEATURE_REASONS)) {
      expect(reason.trim().length).toBeGreaterThan(20);
      // A reason that only names the feature explains nothing.
      expect(reason.toLowerCase()).not.toBe(feature.toLowerCase());
    }
  });

  it('does not describe an enabled feature as impossible', () => {
    for (const feature of Object.keys(FEATURE_REASONS) as (keyof typeof FEATURE_REASONS)[]) {
      if (!isEnabled(feature)) continue;
      // The failure this catches: a feature ships and its reason still says the
      // backend does not exist.
      expect(FEATURE_REASONS[feature]).not.toMatch(
        /no (server|backend|ai|data source)|is not connected|not ingested|never wired/i,
      );
    }
  });

  it('reports organisations as available, because they are', () => {
    expect(isEnabled('organizations')).toBe(true);
    expect(disabledFeatures()).not.toContain('organizations');
  });

  it('still withholds everything that has no server behind it', () => {
    // These are the ones whose reasons are load-bearing: turning any of them on
    // would put invented output in front of somebody.
    for (const feature of ['ai', 'aiAssistant', 'socialAnalytics', 'hashtagResearch'] as const) {
      expect(isEnabled(feature)).toBe(false);
    }
  });
});
