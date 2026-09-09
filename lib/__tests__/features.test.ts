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
 * This file was part of how it drifted. It asserted that `ai`, `aiAssistant`,
 * `socialAnalytics` and `hashtagResearch` were off "because they have no
 * server behind them", and by then all four did: POST /chat/ai,
 * ai-assistant.service.ts, GET /discover/hashtags/:hashtag, and
 * SocialSyncService writing the snapshots the growth endpoint reads. Pinning a
 * claim keeps it from drifting quietly; it does not keep it true, and the
 * assertion has to move when the codebase is what moved.
 *
 * So the checks below test the record's internal honesty — that a reason never
 * contradicts its flag — rather than freezing any particular flag.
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
      // The failure this catches: a feature ships and its reason still opens by
      // saying the backend does not exist. Reasons that mention an absence
      // later — as history, or as a caveat about data — read fine.
      expect(FEATURE_REASONS[feature].slice(0, 40)).not.toMatch(
        /no (server|backend|ai|data source)|is not connected|not ingested|never wired/i,
      );
    }
  });

  it('opens an available feature by saying so', () => {
    for (const feature of Object.keys(FEATURE_REASONS) as (keyof typeof FEATURE_REASONS)[]) {
      if (!isEnabled(feature)) continue;
      expect(FEATURE_REASONS[feature]).toMatch(/^(Available|Ingestion is built)/);
    }
  });

  it('reports organisations as available, because they are', () => {
    expect(isEnabled('organizations')).toBe(true);
    expect(disabledFeatures()).not.toContain('organizations');
  });

  it('opens subscriptions, which now has a server — but charges nobody', () => {
    // Nothing in server/src touches the Subscription model, and the two routes
    // the client used to call for it did not exist — see
    // server/src/common/api-client-routes.spec.ts.
    /*
      This asserted `false`, on the premise that nothing in the server touched
      the Subscription model. That stopped being true on 9 Sep 2026:
      /account/subscription answers, and plans, seats, trials and cancellation
      are enforced.

      What has NOT changed is that nothing charges anybody — no price is
      published and there is no provider call — so the flag is on and the
      reason says so. A test pinning a claim has to be revisited when the claim
      is what changed; that is the same lesson this file's own header records
      about the six flags that had already drifted.
    */
    expect(isEnabled('subscriptions')).toBe(true);
    expect(FEATURE_REASONS.subscriptions).toMatch(/Nothing charges anybody/);
    // Nothing is withheld any more, which is the point of the change.
    expect(disabledFeatures()).toEqual([]);
    // Was /no paid plans/. There are plans now; what there is no such thing as
    // is a PRICE, and the reason has to keep saying that.
    expect(FEATURE_REASONS.subscriptions).toMatch(/no price has been published/i);
  });
});
