/**
 * Instilify design tokens.
 *
 * Every screen was hardcoding the same hex values, so a single palette change
 * meant editing a dozen files. Import from here instead.
 */

export const palette = {
  // Surfaces
  bg: '#0c0c1d',
  surface: '#131330',
  surfaceRaised: '#161638',
  surfaceHigh: '#1a1a3e',

  // Text
  text: '#e8e8ed',
  textMuted: '#b0b0c8',
  textDim: '#8888a8',
  textFaint: '#6b6b8d',
  textGhost: '#4a4a6a',
  textDisabled: '#3a3a5a',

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

  primary: '#7c5cfc',
  primaryLight: '#a78bfa',
  primarySoft: '#b4a0ff',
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
  primary: ['#7c5cfc', '#a78bfa'] as const,
  /** Named for the sweep, not the identity — see `palette.brand`. */
  brand: ['#7c5cfc', '#30e8bd'] as const,
  sunset: ['#7c5cfc', '#f0a8d0'] as const,
  mint: ['#30e8bd', '#22d3ee'] as const,
  blush: ['#f0a8d0', '#fca5a5'] as const,
  gold: ['#ffb347', '#fcd34d'] as const,
  ocean: ['#3b82f6', '#818cf8'] as const,
  card: ['#161638', '#1a1a3e'] as const,
  balance: ['#1a1a3e', '#161638', '#131330'] as const,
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
