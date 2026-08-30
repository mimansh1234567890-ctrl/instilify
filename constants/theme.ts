/**
 * Instilify design tokens.
 *
 * Every screen was hardcoding the same hex values, so a single palette change
 * meant editing a dozen files. Import from here instead.
 */

export const palette = {
  // Surfaces
  bg: '#14100E',
  surface: '#1C1714',
  surfaceRaised: '#221B17',
  surfaceHigh: '#2A211C',

  // Text
  text: '#EDE7E3',
  textMuted: '#B5A9A1',
  textDim: '#9A8F88',

  /**
   * `textFaint` and `textGhost` are the same colour as `textDim`, and that is
   * the honest outcome rather than an oversight.
   *
   * They used to be #7D746E and #5C5550. Measured against the four grounds
   * this app paints on, that is 3.45–4.14:1 and 2.15–2.59:1 — neither reaches
   * the 4.5:1 AA needs for body text, and #5C5550 does not reach the 3:1 that
   * non-text needs either. Between them they carried 299 call sites: 111
   * placeholders, 108 text styles (several at 9–12px) and 74 icons.
   *
   * A ground this dark simply does not afford six legible steps of warm grey.
   * Raising the two to AA put them within 0.42 of `textDim`, which is not a
   * step anyone can see — so they resolve to `textDim` instead of pretending
   * to be one. The names are kept so those 299 sites did not have to churn.
   *
   * The hierarchy below `textMuted` now has to come from size and weight
   * rather than lightness. That is a design decision worth making
   * deliberately; `contrast.test.ts` will fail if these are darkened again.
   */
  textFaint: '#9A8F88',
  textGhost: '#9A8F88',

  /**
   * Reserved for genuinely disabled controls, which WCAG exempts. At 1.52:1
   * on the raised surface it must never carry text a user is meant to read.
   */
  textDisabled: '#453F3B',

  /**
   * The brand, and the colour the app is actually painted in.
   *
   * These are not the same thing yet, and saying so is the point of this
   * comment. `brand` is the identity — it is what the website uses, what the
   * app icon and splash are drawn in, and what the founder confirmed.
   * `primary` is what 3601 references across the app currently render.
   *
   * Repainting those blind would change every gradient, badge and contrast
   * relationship in the product with nobody having looked at a screen, so it is
   * a deliberate open decision rather than an oversight. Until then this file
   * tells the truth about both.
   */
  /**
   * Orange leads, red emphasises.
   *
   * The mark is built from both: an orange block stepped above a red one. In
   * the interface orange carries primary action and the product's own states —
   * escrow, selection, active navigation — and red is reserved for emphasis,
   * so it keeps its weight.
   *
   * `brandInk` is a warm dark, not the app's current `bg`. That one is a cool
   * navy and a warm brand fights it; this is the ground the mark is drawn for.
   */
  brand: '#F2762E',
  brandStrong: '#E0402F',
  brandInk: '#14100E',

  primary: '#F2762E',
  primaryLight: '#F79553',
  primarySoft: '#FAAE7B',

  /**
   * What a label must be when it sits ON the primary fill.
   *
   * The old primary was a purple dark enough for white text. Orange is not:
   * #EDE7E3 on #F2762E is 2.31:1, which fails even the large-text bar, while
   * the ink is 6.67:1. No orange gives good contrast with both — darkening it
   * until white works drops it to 3.06:1 against the ground, where the button
   * stops separating from the page. So filled primary controls take dark ink,
   * which is what warm brands do.
   */
  onPrimary: '#14100E',
  mint: '#30e8bd',
  cyan: '#22d3ee',
  pink: '#f0a8d0',
  amber: '#ffb347',
  blue: '#3b82f6',
  indigo: '#818cf8',
  danger: '#ff6b6b',

  // Hairlines
  border: 'rgba(255,255,255,0.04)',
  borderSoft: 'rgba(255,255,255,0.03)',
  borderStrong: 'rgba(255,255,255,0.06)',
  fill: 'rgba(255,255,255,0.03)',
  fillRaised: 'rgba(255,255,255,0.04)',
} as const;

/** Brand gradients. Tuples, so they satisfy LinearGradient's `readonly [c, c, ...c[]]`. */
export const gradients = {
  primary: ['#F2762E', '#F79553'] as const,
  /** The mark's own two colours, in its own order. */
  brand: ['#F2762E', '#E0402F'] as const,
  /* `sunset` lived here: ['#E0402F', '#F2762E'], `brand` reversed. It led with
     brandStrong, where the brand ink measures 4.45:1 and white 4.25:1 —
     neither reaching 4.5, so a label on it could only ever be large text. Its
     one consumer was a 46px avatar carrying 16px bold initials. Removed
     rather than kept as a duplicate whose only distinguishing property was
     that it had no legible label colour. */
  mint: ['#30e8bd', '#22d3ee'] as const,
  blush: ['#f0a8d0', '#fca5a5'] as const,
  gold: ['#ffb347', '#fcd34d'] as const,
  ocean: ['#3b82f6', '#818cf8'] as const,
  card: ['#221B17', '#2A211C'] as const,
  balance: ['#2A211C', '#221B17', '#1C1714'] as const,
} as const;

export type Gradient = readonly [string, string, ...string[]];

/** `alpha(palette.mint, 0.12)` instead of the `color + '15'` string trick. */
export function alpha(hex: string, opacity: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;
