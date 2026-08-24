import type { TextStyle } from 'react-native';

/**
 * How this product reads.
 *
 * ── What this replaced ─────────────────────────────────────────────────
 *
 * Twenty-eight distinct font sizes across the app and no tokens at all — 9, 10,
 * 11, 12, 13, 14, 15, 16, 17, 18, 20, 22 and more, each chosen at the call site.
 * Sizes one point apart cannot be told apart, so the reader gets no hierarchy
 * from them; they only make the app look assembled rather than designed.
 *
 * The weights were worse. 700, 800 and 900 accounted for 615 uses against 43 for
 * 400 and 500 — almost everything was bold. Emphasis only works against
 * something unemphasised, so a screen where every line is heavy has no emphasis
 * at all, and the eye has nowhere to land first.
 *
 * ── The scale ──────────────────────────────────────────────────────────
 *
 * Six sizes: 12, 15, 17, 20, 24, 32. The first draft had eight and failed its
 * own test — 12 against 13, 15 against 16, 19 against 20. A single point is not
 * a level anybody perceives; it is a decision that cost something and bought
 * nothing.
 *
 * The squeeze was three prose sizes stacked inside three points. Two is enough:
 * what you read, and what sits under it.
 *
 * Body is 15 because this is a product people read numbers off, on a phone held
 * at arm's length.
 */
export const type = {
  /** One per screen at most — a balance, an earnings figure. */
  display: { fontSize: 32, fontWeight: '700', lineHeight: 38, letterSpacing: -0.6 },

  /** Screen titles. */
  h1: { fontSize: 24, fontWeight: '700', lineHeight: 30, letterSpacing: -0.4 },
  /** Section headings within a screen. */
  h2: { fontSize: 20, fontWeight: '700', lineHeight: 26, letterSpacing: -0.2 },
  /** Card titles, list-row headings. */
  h3: { fontSize: 17, fontWeight: '600', lineHeight: 23 },

  /** The default. Everything that is prose. */
  body: { fontSize: 15, fontWeight: '400', lineHeight: 22 },
  /**
   * Secondary prose, and the same size as a caption on purpose.
   *
   * They were 13 and 12, a distinction nobody could see and every call site had
   * to choose between. One size, two names, because the weight is what differs.
   */
  bodySmall: { fontSize: 12, fontWeight: '400', lineHeight: 18 },

  /** Metadata: timestamps, counts, the line under a name. */
  caption: { fontSize: 12, fontWeight: '400', lineHeight: 18 },
  /** Field labels and pill text. Uppercase is applied at the call site. */
  label: { fontSize: 12, fontWeight: '600', lineHeight: 18, letterSpacing: 0.2 },
  /** Button text. Its own entry so a button never inherits body weight. */
  button: { fontSize: 15, fontWeight: '600', lineHeight: 20 },

  /**
   * Money and counts.
   *
   * Tabular figures so a column of amounts aligns on the decimal instead of
   * shifting as digits change — the difference between a ledger and a list.
   */
  stat: {
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 26,
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  statSmall: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
} as const satisfies Record<string, TextStyle>;

export type TypeToken = keyof typeof type;
