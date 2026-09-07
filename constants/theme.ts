import type { TextStyle } from 'react-native';

/**
 * Instilify design tokens.
 *
 * Every screen was hardcoding the same hex values, so a single palette change
 * meant editing a dozen files. Import from here instead.
 */

/**
 * The identity palette — ink, seal, turmeric, paper.
 *
 * These are the four names `web/src/app/globals.css` already gives its colours,
 * and they are the language the brand was designed in: a product that holds a
 * stranger's money between two people makes **a document, sealed**. The app
 * icon is that seal — a red disc ringed by sixteen dots.
 *
 * ── Why this sits BESIDE `palette` rather than replacing it ────────────
 *
 * `palette.primary` (#F2762E, an orange) is rendered by roughly 3,600 call
 * sites. Repainting those is a real decision with its own review, and nothing
 * here forces it. New surfaces use `identity`; existing screens keep working
 * untouched. When the two are reconciled, this block becomes `palette` and the
 * old one goes.
 *
 * The rule the design turns on: **anything that is a record renders on PAPER
 * with ink type; navigation and chrome are INK.** A surface is one or the
 * other, never a mid-grey card between them. See docs/DESIGN_SYSTEM.md.
 */
/**
 * The grounds, named once.
 *
 * `identity` and `palette` were each carrying their own near-black — #12100F
 * and #14100E — and their own raised step: #1B1715 and #221B17. The pairs are
 * 1.003 and 1.048 apart in contrast, which is to say invisible. Nobody could
 * ever have seen the difference; they would only ever have seen the DRIFT,
 * once someone warmed one of them and not the other.
 *
 * So there is one value per ground now, and where they disagreed the app's own
 * won: 140 files reach for `palette.bg` and three for `identity.ink`, and
 * making three follow a hundred and forty is the safe direction. The design
 * docs and artboards say #12100F; they are describing #14100E to within two
 * parts in 255, and this comment is the reconciliation.
 */
const GROUND = '#14100E';
const GROUND_RAISED = '#221B17';

/**
 * The other two colours that were being kept twice.
 *
 * `identity.seal` and `palette.brandStrong` were both #E0402F — the same six
 * characters typed in two places, ΔE 0.00 apart. And `identity.paper`
 * (#F2EAE0), `onInk.primary` (#F2EAE0) and `palette.text` (#EDE7E3) were three
 * names for "the light one", ΔE 3.34 across the pair that disagreed.
 *
 * Where the ground merge let the app's own value win on weight of usage, this
 * one goes the other way, and for a reason rather than a preference: text on
 * ink being exactly the colour of paper is not a coincidence to be tidied away,
 * it is the relationship the whole system is built on, inverted. So PAPER is
 * the value, and `palette.text` now derives from it. 147 files shift by ΔE
 * 3.34, which is below the threshold anyone can see.
 */
const SEAL = '#E0402F';
const PAPER = '#F2EAE0';

export const identity = {
  /** The ground. A warm near-black, not a neutral one. */
  ink: GROUND,
  inkRaised: GROUND_RAISED,
  /** A real surface for records, not a text colour. */
  paper: PAPER,
  /** The second sheet showing behind the first. */
  paperPly: '#E7DCCE',
  /** Structure, never a tint. The seal itself. */
  seal: SEAL,
  sealDeep: '#B8452E',
  /** Reserved for the one thing on a screen that costs money if missed. */
  turmeric: '#E9A13B',
} as const;

/**
 * Ink on paper, and paper on ink, at the three weights each is used at.
 *
 * Written out rather than computed so a call site cannot invent a fourth
 * opacity — three steps is the hierarchy, and a fourth is somebody guessing.
 */
export const onPaper = {
  primary: '#12100F',
  secondary: 'rgba(18,16,15,0.62)',
  /**
   * `faint` is the same ink as `secondary`, and that is the honest outcome
   * rather than an oversight — the same one `palette.textFaint` reached, for
   * the same reason.
   *
   * It shipped at 0.42, then 0.48: 2.72:1 and 3.24:1 on paper. Neither reaches
   * the 4.5:1 AA needs for body text, and every one of its call sites IS body
   * text — measured across the papered screens it carries type at 8.5px to
   * 13px, none of which is WCAG "large". Raising it to AA puts it within 0.3
   * of `secondary`, which is not a step anyone can see.
   *
   * So it resolves to `secondary` instead of pretending to be a third level.
   * The name is kept because the call sites are expressing intent — "this is
   * the quiet one" — and the hierarchy comes from size and weight, which those
   * sites already carry.
   */
  faint: 'rgba(18,16,15,0.62)',
  rule: 'rgba(18,16,15,0.14)',
  hairline: 'rgba(18,16,15,0.08)',
} as const;

export const onInk = {
  primary: PAPER,
  secondary: 'rgba(242,234,224,0.60)',
  /** Collapsed into `secondary` for the reason spelled out on `onPaper.faint`:
   *  at 0.42 it was 3.64:1 on the ground and lower still on a raised surface,
   *  and everything it carries is body-size text. */
  faint: 'rgba(242,234,224,0.60)',
  rule: 'rgba(242,234,224,0.13)',
} as const;

/**
 * Figures — the type every number wears.
 *
 * The app already loads SpaceMono on every cold start (see `app/_layout.tsx`)
 * and, until this, used it nowhere: the whole bundle was paying for a face it
 * never set. Money is what it is for.
 *
 * Two reasons a figure is monospaced here rather than just bold:
 *
 * 1. **Columns line up.** A statement is read down the right edge, comparing
 *    magnitudes. With proportional digits ₹1,11,000 is visibly narrower than
 *    ₹88,888 and the column lies about which is bigger. `tabular-nums` fixes
 *    the advance width even on faces that are otherwise proportional, so it is
 *    set here too — belt and braces, since a fallback face may substitute.
 * 2. **It marks a figure as recorded rather than composed.** A number in the
 *    body face is a claim; a number in the ledger face is an entry. That is
 *    the whole difference this design is trying to make legible, and it costs
 *    one font family to say it.
 *
 * Spread onto the Text style, don't nest — `style={[s.amount, figure]}`.
 * Letter-spacing is negative because SpaceMono sets loose at display sizes.
 */
export const figure: TextStyle = {
  fontFamily: 'SpaceMono',
  fontVariant: ['tabular-nums'],
  letterSpacing: -0.5,
};

export const palette = {
  // Surfaces
  bg: GROUND,
  surface: '#1C1714',
  surfaceRaised: GROUND_RAISED,
  surfaceHigh: '#2A211C',

  // Text
  text: PAPER,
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
  brandStrong: SEAL,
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
