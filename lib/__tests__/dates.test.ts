import { shortDate, fullDate, monthYear, dateTime, relativeDay, isOverdue, NO_DATE , dayKey, overdueLabel } from '../dates';

/**
 * Dates, at the values an API actually sends.
 *
 * The bug this replaces: `new Date(d).toISOString().slice(0, 10)` on the
 * invoice list. It printed "2026-09-16" in a product that writes "16 Sept"
 * everywhere else, and `toISOString` converts to UTC — a due date at 00:30 IST
 * is 19:00 the day before in UTC, so it showed the wrong day.
 */
describe('dates', () => {
  it('says nothing when there is nothing', () => {
    for (const empty of [null, undefined, '']) {
      expect(shortDate(empty)).toBe(NO_DATE);
      expect(fullDate(empty)).toBe(NO_DATE);
      expect(monthYear(empty)).toBe(NO_DATE);
      expect(dateTime(empty)).toBe(NO_DATE);
      expect(relativeDay(empty)).toBe(NO_DATE);
    }
  });

  it('says nothing for a value it cannot parse', () => {
    // An API can send anything; a screen must not render "Invalid Date".
    for (const junk of ['not a date', 'null', '0000-00-00']) {
      expect(shortDate(junk)).toBe(NO_DATE);
      expect(fullDate(junk)).toBe(NO_DATE);
    }
  });

  it('formats the day the caller means, not the UTC one', () => {
    /*
     * Half past midnight, local time. `toISOString().slice(0, 10)` gives the
     * previous day anywhere east of UTC — which is everywhere this product
     * ships.
     */
    const justAfterMidnight = new Date(2026, 8, 16, 0, 30);
    expect(shortDate(justAfterMidnight)).toContain('16');
    expect(fullDate(justAfterMidnight)).toContain('16');
    expect(fullDate(justAfterMidnight)).toContain('2026');
    expect(justAfterMidnight.toISOString().slice(0, 10)).not.toContain('-16');
  });

  it('keeps the year out of a short date and in a full one', () => {
    const d = new Date(2026, 8, 16, 12, 0);
    expect(shortDate(d)).not.toContain('2026');
    expect(fullDate(d)).toContain('2026');
    expect(monthYear(d)).toContain('2026');
  });

  it('counts days by calendar, not by elapsed time', () => {
    const now = new Date(2026, 8, 16, 9, 0);
    // Late tonight is still today, even though it is 14 hours away.
    expect(relativeDay(new Date(2026, 8, 16, 23, 0), now)).toBe('today');
    expect(relativeDay(new Date(2026, 8, 17, 1, 0), now)).toBe('tomorrow');
    expect(relativeDay(new Date(2026, 8, 15, 23, 0), now)).toBe('yesterday');
    expect(relativeDay(new Date(2026, 8, 20, 0, 0), now)).toBe('in 4 days');
    expect(relativeDay(new Date(2026, 8, 10, 0, 0), now)).toBe('6 days ago');
  });

  it('treats a due date as overdue only after its day has passed', () => {
    const now = new Date(2026, 8, 16, 9, 0);
    // Due today at 8am: the day is not over, so it is not overdue yet.
    expect(isOverdue(new Date(2026, 8, 16, 8, 0), now)).toBe(false);
    expect(isOverdue(new Date(2026, 8, 15, 23, 59), now)).toBe(true);
    expect(isOverdue(null, now)).toBe(false);
  });

  it('puts a time on a date only when asked', () => {
    const d = new Date(2026, 8, 16, 16, 30);
    expect(dateTime(d)).toContain('16');
    expect(dateTime(d)).toMatch(/\d{1,2}:\d{2}/);
    expect(shortDate(d)).not.toMatch(/\d{1,2}:\d{2}/);
  });
});


/**
 * Which day a moment belongs to, from where the reader is standing.
 *
 * The scheduler built its week strip with `toISOString().slice(0, 10)`, which
 * answers in UTC. In IST local midnight is 18:30 the previous day, so the strip
 * labelled tomorrow with today's key and an event at 14:30Z landed on a day
 * that had no button. The calendar rendered empty with the row one square away,
 * and it read as missing data rather than a wrong key.
 */
describe('dayKey', () => {
  it('answers in the local day, not the UTC one', () => {
    // 30 August, 00:30 local. In any zone ahead of UTC this is still 29 August
    // in UTC, and `toISOString()` would say so.
    const justAfterLocalMidnight = new Date(2026, 7, 30, 0, 30);
    expect(dayKey(justAfterLocalMidnight)).toBe('2026-08-30');
  });

  it('agrees with itself across a day boundary', () => {
    // The two sides of the comparison — a strip built from local midnight, and
    // an event parsed from an ISO string — have to land on the same key.
    const midnight = new Date(2026, 7, 30, 0, 0, 0);
    const evening = new Date(2026, 7, 30, 23, 59, 0);
    expect(dayKey(midnight)).toBe(dayKey(evening));
  });

  it('pads the month and the day, so keys sort and compare as strings', () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('overdueLabel', () => {
  const now = new Date(2026, 7, 29, 9, 0); // 29 Aug 2026, 09:00 local

  it('counts whole local days, not hours', () => {
    // Due 6pm yesterday. Fifteen hours ago, but a person calls that one day.
    expect(overdueLabel(new Date(2026, 7, 28, 18, 0), now)).toBe('1 day late');
  });

  it('names today as today', () => {
    expect(overdueLabel(new Date(2026, 7, 29, 23, 30), now)).toBe('Due today');
  });

  it('does not call a future date late', () => {
    expect(overdueLabel(new Date(2026, 7, 31, 9, 0), now)).toBe('Not due yet');
  });

  it('pluralises', () => {
    expect(overdueLabel(new Date(2026, 7, 20, 10, 0), now)).toBe('9 days late');
  });

  it('says so when there is no due date', () => {
    expect(overdueLabel(null, now)).toBe('No due date');
    expect(overdueLabel('not a date', now)).toBe('No due date');
  });
});

describe('no screen formats a day in UTC', () => {
  const fs = jest.requireActual<{
    readFileSync(p: string, encoding: string): string;
    readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  }>('fs');

  function walk(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = `${dir}/${e.name}`;
      if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
      return /\.tsx?$/.test(e.name) ? [full] : [];
    });
  }

  /**
   * `toISOString().split('T')[0]` reads as "just the date part" and is a UTC
   * day. In IST that is yesterday until 5:30am. The deal tracker loaded a close
   * date that way and wrote the form value straight back, so every edit moved
   * the date one day earlier.
   */
  it('uses dayKey rather than slicing an ISO string', () => {
    const guilty = walk('app')
      .concat(walk('components'))
      .filter((f) => {
        const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
        return /toISOString\(\)\s*\.\s*(split\('T'\)\[0\]|slice\(0,\s*10\))/.test(src);
      });
    expect(guilty).toEqual([]);
  });
});
