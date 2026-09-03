import {
  audienceSignals,
  spikeNote,
  SPIKE_MAX_DAYS,
  SPIKE_PERCENT,
  type Snapshot,
} from '../audience-signals';

/**
 * The brief asked for an authenticity score from engagement rates.
 *
 * `AudienceSnapshot` has no likes or comments column, so an audience-wide
 * engagement rate cannot be computed from it. `ContentOutcome` does hold
 * engagement, but only for sponsored posts run through Instilify — a handful
 * of self-selected posts, which characterises nobody's whole audience.
 *
 * These tests pin what the data genuinely supports and, just as importantly,
 * that the limit is carried alongside every answer.
 */

const day = (n: number) => new Date(Date.UTC(2026, 7, n));

const snap = (over: Partial<Snapshot> & { followers: number; fetchedAt: Date }): Snapshot => ({
  following: 500,
  mediaCount: 100,
  source: 'PLATFORM_API',
  ...over,
});

describe('audienceSignals', () => {
  it('reports nothing measured when there is no verified history', () => {
    const s = audienceSignals([]);
    expect(s.latestFollowers).toBeNull();
    expect(s.netChange).toBeNull();
    expect(s.limits.join(' ')).toContain('No platform-verified history');
  });

  it('ignores creator-reported figures entirely', () => {
    // Otherwise anyone could flatten their own history by typing a number.
    const s = audienceSignals([
      snap({ followers: 1000, fetchedAt: day(1), source: 'CREATOR_REPORTED' }),
      snap({ followers: 9_000_000, fetchedAt: day(2), source: 'CREATOR_REPORTED' }),
    ]);
    expect(s.snapshots).toBe(0);
    expect(s.latestFollowers).toBeNull();
  });

  it('always says authenticity cannot be assessed, however much history there is', () => {
    // The limit that makes the rest of it honest. It must not disappear once
    // there is enough data to look confident.
    for (const rows of [
      [],
      [snap({ followers: 1000, fetchedAt: day(1) })],
      [snap({ followers: 1000, fetchedAt: day(1) }), snap({ followers: 1100, fetchedAt: day(9) })],
    ]) {
      expect(audienceSignals(rows).limits.join(' ')).toContain('authenticity cannot be assessed');
    }
  });

  it('says so when a single snapshot cannot show change', () => {
    const s = audienceSignals([snap({ followers: 1000, fetchedAt: day(1) })]);
    expect(s.latestFollowers).toBe(1000);
    expect(s.netChange).toBeNull();
    expect(s.limits.join(' ')).toContain('no change over time');
  });

  it('measures the net change across the window, including a fall', () => {
    const s = audienceSignals([
      snap({ followers: 1000, fetchedAt: day(1) }),
      snap({ followers: 900, fetchedAt: day(11) }),
    ]);
    expect(s.netChange).toBe(-100);
    expect(s.windowDays).toBe(10);
  });
});

describe('spikes', () => {
  it('flags a jump over the threshold in a day', () => {
    const s = audienceSignals([
      snap({ followers: 10_000, fetchedAt: day(1) }),
      snap({ followers: 14_100, fetchedAt: day(2) }),
    ]);
    expect(s.spikes).toHaveLength(1);
    expect(s.spikes[0]).toMatchObject({ from: 10_000, to: 14_100, gained: 4100, percent: 41 });
  });

  it('does not flag ordinary growth just under the threshold', () => {
    const justUnder = Math.floor(10_000 * (1 + (SPIKE_PERCENT - 1) / 100));
    const s = audienceSignals([
      snap({ followers: 10_000, fetchedAt: day(1) }),
      snap({ followers: justUnder, fetchedAt: day(2) }),
    ]);
    expect(s.spikes).toEqual([]);
  });

  it('does not flag the same growth spread over weeks', () => {
    // A jump over a fortnight is growth, not an event, and calling it one
    // would make the list noise.
    const s = audienceSignals([
      snap({ followers: 10_000, fetchedAt: day(1) }),
      snap({ followers: 14_000, fetchedAt: day(20) }),
    ]);
    expect(s.spikes).toEqual([]);
  });

  it('flags a jump right at the edge of the window it allows', () => {
    const s = audienceSignals([
      snap({ followers: 10_000, fetchedAt: day(1) }),
      snap({ followers: 14_000, fetchedAt: day(1 + SPIKE_MAX_DAYS) }),
    ]);
    expect(s.spikes).toHaveLength(1);
  });

  it('never flags a fall as a spike', () => {
    const s = audienceSignals([
      snap({ followers: 10_000, fetchedAt: day(1) }),
      snap({ followers: 4000, fetchedAt: day(2) }),
    ]);
    expect(s.spikes).toEqual([]);
  });

  it('does not divide by zero on an account that started at nothing', () => {
    const s = audienceSignals([
      snap({ followers: 0, fetchedAt: day(1) }),
      snap({ followers: 500, fetchedAt: day(2) }),
    ]);
    expect(s.spikes).toEqual([]);
    expect(s.latestFollowers).toBe(500);
  });

  it('finds every spike, not only the first', () => {
    const s = audienceSignals([
      snap({ followers: 1000, fetchedAt: day(1) }),
      snap({ followers: 1500, fetchedAt: day(2) }),
      snap({ followers: 1600, fetchedAt: day(3) }),
      snap({ followers: 3000, fetchedAt: day(4) }),
    ]);
    expect(s.spikes).toHaveLength(2);
  });

  it('reads snapshots that arrive out of order', () => {
    const s = audienceSignals([
      snap({ followers: 14_100, fetchedAt: day(2) }),
      snap({ followers: 10_000, fetchedAt: day(1) }),
    ]);
    expect(s.spikes).toHaveLength(1);
    expect(s.latestFollowers).toBe(14_100);
  });
});

describe('followRatio', () => {
  it('is following over followers', () => {
    const s = audienceSignals([snap({ followers: 1000, following: 250, fetchedAt: day(1) })]);
    expect(s.followRatio).toBe(0.25);
  });

  it('is null rather than infinite on zero followers', () => {
    const s = audienceSignals([snap({ followers: 0, following: 900, fetchedAt: day(1) })]);
    expect(s.followRatio).toBeNull();
  });
});

describe('spikeNote', () => {
  it('says nothing at all when there is nothing to report', () => {
    // Null rather than "looks fine": this has no basis for reassurance, and
    // offering one would be the invented score in a friendlier costume.
    expect(spikeNote(audienceSignals([snap({ followers: 1000, fetchedAt: day(1) })]))).toBeNull();
  });

  it('reports the largest jump, with the dates and both counts', () => {
    const note = spikeNote(
      audienceSignals([
        snap({ followers: 1000, fetchedAt: day(1) }),
        snap({ followers: 1300, fetchedAt: day(2) }),
        snap({ followers: 5000, fetchedAt: day(3) }),
      ]),
    );
    expect(note).toContain('2026-08-03');
    expect(note).toContain('1,300');
    expect(note).toContain('5,000');
  });

  it('does not call it fraud', () => {
    // It is evidence to weigh, not a verdict. Real posts travel.
    const note = spikeNote(
      audienceSignals([
        snap({ followers: 1000, fetchedAt: day(1) }),
        snap({ followers: 5000, fetchedAt: day(2) }),
      ]),
    );
    expect(note).toContain('real posts travel too');
    expect(note?.toLowerCase()).not.toContain('fake');
    expect(note?.toLowerCase()).not.toContain('bot');
  });
});
