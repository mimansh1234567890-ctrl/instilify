import {
  formatTimestamp,
  InvalidTimestamp,
  orderForCreator,
  outstanding,
  parseTimestamp,
  type Comment,
} from '../deliverable-comments';

/**
 * The failure this guards: sending a creator to the wrong second of their own
 * video, which is the one thing timestamped feedback exists to prevent.
 */

describe('parseTimestamp', () => {
  it.each([
    ['0:14', 14],
    ['1:30', 90],
    ['10:00', 600],
    ['1:02:03', 3723],
    ['45', 45],
    ['0:00', 0],
  ])('reads %s as %d seconds', (input, expected) => {
    expect(parseTimestamp(input)).toBe(expected);
  });

  it('treats an empty timestamp as being about the whole piece', () => {
    // Not zero. Zero is a claim about the first frame, and plenty of feedback
    // — "too long", "wrong music" — is about none of it in particular.
    expect(parseTimestamp('')).toBeNull();
    expect(parseTimestamp('   ')).toBeNull();
    expect(parseTimestamp(null)).toBeNull();
    expect(parseTimestamp(undefined)).toBeNull();
  });

  it('refuses minutes or seconds above 59 rather than carrying them', () => {
    // 1:75 is not a time. Reading it as 2:15 puts the note 15 seconds from
    // where the reviewer meant, and nobody finds out.
    expect(() => parseTimestamp('1:75')).toThrow(InvalidTimestamp);
    expect(() => parseTimestamp('1:70:00')).toThrow(InvalidTimestamp);
  });

  it('accepts a plain number of seconds above 59, which is unambiguous', () => {
    expect(parseTimestamp('90')).toBe(90);
  });

  it.each(['abc', '1:2:3:4', '-5', '1.5', '0:1a', ':30'])('refuses %s', (bad) => {
    expect(() => parseTimestamp(bad)).toThrow(InvalidTimestamp);
  });

  it('refuses anything past four hours', () => {
    expect(() => parseTimestamp('5:00:00')).toThrow(InvalidTimestamp);
    expect(() => parseTimestamp(4 * 60 * 60 + 1)).toThrow(InvalidTimestamp);
  });

  it('takes a number as seconds, and refuses a fractional one', () => {
    expect(parseTimestamp(14)).toBe(14);
    expect(() => parseTimestamp(14.5)).toThrow(InvalidTimestamp);
    expect(() => parseTimestamp(-1)).toThrow(InvalidTimestamp);
  });
});

describe('formatTimestamp', () => {
  it.each([
    [14, '0:14'],
    [90, '1:30'],
    [600, '10:00'],
    [3723, '1:02:03'],
    [0, '0:00'],
  ])('shows %d seconds as %s', (seconds, expected) => {
    expect(formatTimestamp(seconds)).toBe(expected);
  });

  it('says "whole piece" rather than a time nobody gave', () => {
    expect(formatTimestamp(null)).toBe('Whole piece');
  });

  it('round-trips whatever a reviewer types', () => {
    for (const t of ['0:14', '1:30', '1:02:03', '0:00']) {
      expect(formatTimestamp(parseTimestamp(t))).toBe(t);
    }
  });
});

describe('orderForCreator', () => {
  const c = (over: Partial<Comment> & { id: string }): Comment => ({
    atSeconds: null,
    body: '',
    createdAt: new Date('2026-09-01T00:00:00Z'),
    resolvedAt: null,
    ...over,
  });

  it('puts unresolved notes before resolved ones', () => {
    const out = orderForCreator([
      c({ id: 'done', atSeconds: 10, resolvedAt: new Date() }),
      c({ id: 'todo', atSeconds: 20 }),
    ]);
    expect(out.map((x) => x.id)).toEqual(['todo', 'done']);
  });

  it('walks forward through the video rather than replaying the reviewer', () => {
    // Sorting by creation date — the obvious default — gives the creator the
    // reviewer's train of thought instead of a route through their own file.
    const out = orderForCreator([
      c({ id: 'late', atSeconds: 90, createdAt: new Date('2026-09-01T00:00:01Z') }),
      c({ id: 'early', atSeconds: 14, createdAt: new Date('2026-09-01T00:00:02Z') }),
      c({ id: 'middle', atSeconds: 45, createdAt: new Date('2026-09-01T00:00:03Z') }),
    ]);
    expect(out.map((x) => x.id)).toEqual(['early', 'middle', 'late']);
  });

  it('puts notes about the whole piece first', () => {
    // They may change what you do with all the others.
    const out = orderForCreator([
      c({ id: 'at-5', atSeconds: 5 }),
      c({ id: 'overall', atSeconds: null }),
    ]);
    expect(out.map((x) => x.id)).toEqual(['overall', 'at-5']);
  });

  it('keeps two notes on the same second in the order they were written', () => {
    const out = orderForCreator([
      c({ id: 'second', atSeconds: 30, createdAt: new Date('2026-09-01T00:00:02Z') }),
      c({ id: 'first', atSeconds: 30, createdAt: new Date('2026-09-01T00:00:01Z') }),
    ]);
    expect(out.map((x) => x.id)).toEqual(['first', 'second']);
  });

  it('does not mutate what it was given', () => {
    const input = [c({ id: 'b', atSeconds: 20 }), c({ id: 'a', atSeconds: 10 })];
    orderForCreator(input);
    expect(input.map((x) => x.id)).toEqual(['b', 'a']);
  });

  it('handles an empty list', () => {
    expect(orderForCreator([])).toEqual([]);
  });
});

describe('outstanding', () => {
  it('counts only what is left to do', () => {
    const rows = [
      { id: '1', atSeconds: null, body: '', createdAt: new Date(), resolvedAt: null },
      { id: '2', atSeconds: null, body: '', createdAt: new Date(), resolvedAt: new Date() },
      { id: '3', atSeconds: null, body: '', createdAt: new Date(), resolvedAt: null },
    ];
    expect(outstanding(rows)).toBe(2);
  });

  it('is zero on an empty list, which is a real answer here', () => {
    expect(outstanding([])).toBe(0);
  });
});
