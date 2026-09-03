import { MIN_SAMPLES, median, reliabilityFrom, type ReliabilityInput } from '../reliability';

const HOUR = 3_600_000;
const DAY = 86_400_000;

const input = (over: Partial<ReliabilityInput> = {}): ReliabilityInput => ({
  replyMs: [],
  deliveryMs: [],
  revisions: [],
  milestonesWithoutDeadline: 0,
  ...over,
});

describe('median', () => {
  it('sorts numerically, not as text', () => {
    // `[9, 80, 700].sort()` is `[700, 80, 9]`, whose middle is 80 by accident.
    // With hours on the scale this handles, the default comparator would have
    // reported a creator's fastest week as their typical one.
    expect(median([9, 80, 700])).toBe(80);
    expect(median([700, 9, 80])).toBe(80);
    expect(median([2, 10, 1, 100])).toBe(6);
  });

  it('averages the two middle values on an even count', () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it('refuses to invent a middle for nothing', () => {
    expect(() => median([])).toThrow(RangeError);
  });
});

describe('reliability', () => {
  describe('below the sample floor', () => {
    it('publishes nothing from two deals, and says how many there were', () => {
      const r = reliabilityFrom(input({ replyMs: [HOUR, 2 * HOUR] }));

      expect(r.replyHours.value).toBeNull();
      expect(r.replyHours.samples).toBe(2);
      expect(r.replyHours.reason).toMatch(/Only 2 records/);
    });

    it('distinguishes "none yet" from "not enough yet"', () => {
      // A new creator has not failed at anything, and a screen must be able to
      // say so differently from one that has a thin record.
      const none = reliabilityFrom(input());
      expect(none.replyHours.reason).toBe('No answered offers yet.');
      expect(none.onTimeRate.reason).toBe('No milestones with a deadline yet.');
      expect(none.revisions.reason).toBe('No completed milestones yet.');
    });

    it('says "record" rather than "records" for one', () => {
      expect(reliabilityFrom(input({ revisions: [1] })).revisions.reason).toMatch(
        /Only 1 record so far/,
      );
    });

    it('publishes at exactly the floor', () => {
      const r = reliabilityFrom(input({ replyMs: Array(MIN_SAMPLES).fill(HOUR) }));
      expect(r.replyHours.value).toBe(1);
      expect(r.replyHours.reason).toBeNull();
    });
  });

  describe('reply time', () => {
    it('reports the median, so one bad week does not define somebody', () => {
      // A fortnight's silence among four prompt replies. The mean is 70 hours,
      // which describes the fortnight; the median is 2, which describes them.
      const r = reliabilityFrom(input({ replyMs: [HOUR, 2 * HOUR, 2 * HOUR, 3 * HOUR, 14 * DAY] }));
      expect(r.replyHours.value).toBe(2);
    });

    it('rounds to one decimal', () => {
      const r = reliabilityFrom(input({ replyMs: [HOUR / 4, HOUR / 3, HOUR / 3] }));
      expect(r.replyHours.value).toBe(0.3);
    });
  });

  describe('on-time delivery', () => {
    it('counts a submission on the deadline as met', () => {
      // Zero is exactly on the due date. Treating it as late would make the
      // figure disagree with the milestone's own status.
      const r = reliabilityFrom(input({ deliveryMs: [0, 0, 0] }));
      expect(r.onTimeRate.value).toBe(1);
    });

    it('is a share, with late deliveries negative', () => {
      const r = reliabilityFrom(input({ deliveryMs: [DAY, DAY, -DAY, -DAY] }));
      expect(r.onTimeRate.value).toBe(0.5);
    });

    it('reports a genuine zero rather than hiding it', () => {
      // Null means unknown. A creator who missed every deadline is known, and
      // the figure has to be able to say so.
      const r = reliabilityFrom(input({ deliveryMs: [-DAY, -DAY, -DAY] }));
      expect(r.onTimeRate.value).toBe(0);
      expect(r.onTimeRate.reason).toBeNull();
    });
  });

  describe('caveats', () => {
    it('names the milestones left out of the on-time figure', () => {
      const r = reliabilityFrom(
        input({ deliveryMs: [DAY, DAY, DAY], milestonesWithoutDeadline: 11 }),
      );
      expect(r.caveats).toEqual([
        '11 more milestones had no deadline set, so they are not counted here.',
      ]);
    });

    it('makes the singular read like English', () => {
      const r = reliabilityFrom(
        input({ deliveryMs: [DAY, DAY, DAY], milestonesWithoutDeadline: 1 }),
      );
      expect(r.caveats[0]).toBe('1 more milestone had no deadline set, so it is not counted here.');
    });

    it('explains an absent rate when the work simply had no deadlines', () => {
      // Different from "too new": there is plenty of work, and none of it was
      // agreed in a way this figure can judge.
      const r = reliabilityFrom(input({ milestonesWithoutDeadline: 9 }));
      expect(r.onTimeRate.value).toBeNull();
      expect(r.caveats[0]).toMatch(/Deadlines are optional/);
    });

    it('says nothing when there is nothing to say', () => {
      expect(reliabilityFrom(input({ deliveryMs: [DAY, DAY, DAY] })).caveats).toEqual([]);
    });
  });
});
