/**
 * Notes against a moment in a draft.
 *
 * The parsing lives here rather than in a DTO because "0:14" is what a
 * reviewer types and 14 is what the column holds, and getting that wrong
 * sends the creator to the wrong second of their own video — which is the
 * whole thing this feature exists to stop.
 */

export class InvalidTimestamp extends Error {}

/** A sane ceiling. Nothing a brand reviews is longer than four hours. */
export const MAX_SECONDS = 4 * 60 * 60;

/**
 * Reads what a reviewer actually types.
 *
 * `m:ss`, `h:mm:ss`, or plain seconds. Empty means the note is about the
 * whole piece, which is a real and common case — "too long", "wrong music" —
 * and must not be coerced to zero, because zero is a claim about the first
 * frame.
 */
export function parseTimestamp(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;

  if (typeof input === 'number') {
    if (!Number.isInteger(input) || input < 0 || input > MAX_SECONDS) {
      throw new InvalidTimestamp('A timestamp must be a whole number of seconds within four hours.');
    }
    return input;
  }

  const t = input.trim();
  if (t === '') return null;

  const parts = t.split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) {
    throw new InvalidTimestamp('Use m:ss, h:mm:ss, or a number of seconds.');
  }

  // Seconds and minutes above 59 are almost always a typo — 1:75 is not a
  // time, and silently reading it as 2:15 puts the note somewhere the
  // reviewer did not mean.
  const nums = parts.map(Number);
  if (parts.length > 1 && nums.slice(1).some((n) => n > 59)) {
    throw new InvalidTimestamp('Minutes and seconds go up to 59.');
  }

  const seconds =
    parts.length === 1 ? nums[0] : parts.length === 2 ? nums[0] * 60 + nums[1] : nums[0] * 3600 + nums[1] * 60 + nums[2];

  if (seconds > MAX_SECONDS) {
    throw new InvalidTimestamp('That is longer than four hours.');
  }
  return seconds;
}

/** Back the way a person reads it. */
export function formatTimestamp(seconds: number | null): string {
  if (seconds === null) return 'Whole piece';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export type Comment = {
  id: string;
  atSeconds: number | null;
  body: string;
  createdAt: Date;
  resolvedAt: Date | null;
};

/**
 * The order a creator wants to work through them.
 *
 * Unresolved first, because those are the list of things left to do. Then by
 * timestamp so a creator moves forward through their own video once instead
 * of scrubbing back and forth. Notes about the whole piece come before the
 * timestamped ones — they may change what you do with all of them.
 *
 * Sorting by creation date, which is the obvious default, produces the worst
 * possible order: the reviewer's train of thought, replayed at the person who
 * has to act on it.
 */
export function orderForCreator<T extends Comment>(comments: T[]): T[] {
  return comments.slice().sort((a, b) => {
    const aDone = a.resolvedAt !== null;
    const bDone = b.resolvedAt !== null;
    if (aDone !== bDone) return aDone ? 1 : -1;

    if (a.atSeconds === null && b.atSeconds !== null) return -1;
    if (b.atSeconds === null && a.atSeconds !== null) return 1;
    if (a.atSeconds !== null && b.atSeconds !== null && a.atSeconds !== b.atSeconds) {
      return a.atSeconds - b.atSeconds;
    }
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/** What is left to do, which is the number worth putting on a badge. */
export function outstanding(comments: Comment[]): number {
  return comments.filter((c) => c.resolvedAt === null).length;
}
