/**
 * How dates are written on screen, in one place.
 *
 * Twenty-seven call sites formatted dates inline in five different shapes,
 * nine of them a bare `toLocaleDateString()` that follows whatever locale the
 * device is set to — so the same invoice could read "16/9/2026" on one phone
 * and "9/16/2026" on another, in a product whose users are in India.
 *
 * One of them was worse than inconsistent. `new Date(d).toISOString().slice(0,
 * 10)` on the invoice list rendered "2026-09-16", and `toISOString` converts
 * to UTC: a due date at 00:30 IST is 19:00 the previous day in UTC, so it
 * showed the wrong day entirely. ISO is the wire format — it belongs in
 * requests, not on a screen.
 *
 * Every function here takes what an API can actually send: a string, null,
 * undefined, or something unparseable. None of them throws, and none of them
 * invents a date to fill the gap — an absent date reads as an em dash, which
 * is a different thing from a wrong one.
 */

/** What a missing date looks like. Not "today", not "—/—/—". */
export const NO_DATE = '—';

const LOCALE = 'en-IN';

function parse(value?: string | number | Date | null): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "16 Sept" — for rows where the year is obvious from context. */
export function shortDate(value?: string | number | Date | null): string {
  const date = parse(value);
  return date ? date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }) : NO_DATE;
}

/** "16 Sept 2026" — for anything a user might read months later. */
export function fullDate(value?: string | number | Date | null): string {
  const date = parse(value);
  return date
    ? date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })
    : NO_DATE;
}

/** "Sept 2026" — for a month a figure belongs to. */
export function monthYear(value?: string | number | Date | null): string {
  const date = parse(value);
  return date ? date.toLocaleDateString(LOCALE, { month: 'short', year: 'numeric' }) : NO_DATE;
}

/** "16 Sept, 4:30 pm" — when the time of day is part of the fact. */
export function dateTime(value?: string | number | Date | null): string {
  const date = parse(value);
  if (!date) return NO_DATE;
  return `${date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })}, ${date.toLocaleTimeString(
    LOCALE,
    { hour: 'numeric', minute: '2-digit' },
  )}`;
}

/**
 * "in 3 days" / "2 days ago" / "today".
 *
 * Compared by calendar day in the viewer's own timezone, not by elapsed
 * milliseconds: something due at 23:00 tonight is due today, not "in 0 days".
 */
export function relativeDay(value?: string | number | Date | null, now: Date = new Date()): string {
  const date = parse(value);
  if (!date) return NO_DATE;

  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(date) - startOf(now)) / 86_400_000);

  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${Math.abs(days)} days ago`;
}

/** Whether a date has passed, by calendar day. */
export function isOverdue(value?: string | number | Date | null, now: Date = new Date()): boolean {
  const date = parse(value);
  if (!date) return false;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return startOf(date) < startOf(now);
}

/**
 * Which calendar day a moment falls on, where the reader is standing.
 *
 * Not `toISOString().slice(0, 10)`. That answers in UTC, and in IST local
 * midnight is 18:30 the previous day — so a week strip built that way labels
 * tomorrow with today's key, and an event at 14:30Z lands on a day the strip
 * has no button for. The scheduler rendered as an empty calendar with the row
 * sitting one square away, and it looked like a data problem.
 */
export function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * How late something is, in words, counted in local days.
 *
 * The follow-up queue used to badge each row with `task.due` — a field the API
 * has never sent — so every row showed nothing. This counts from the real
 * `dueDate`, and it counts *days* rather than hours: a task due at 6pm
 * yesterday is one day late this morning, not sixteen hours late, which is
 * what a person means by it.
 *
 * Local midnight on both sides, for the same reason `dayKey` is local: a UTC
 * boundary makes everything in IST a day out for the first five and a half
 * hours after midnight.
 */
export function overdueLabel(due: string | Date | null | undefined, now: Date = new Date()): string {
  if (!due) return 'No due date';
  const d = due instanceof Date ? due : new Date(due);
  if (Number.isNaN(d.getTime())) return 'No due date';

  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / 86_400_000);

  if (days < 0) return 'Not due yet';
  if (days === 0) return 'Due today';
  return days === 1 ? '1 day late' : `${days} days late`;
}
