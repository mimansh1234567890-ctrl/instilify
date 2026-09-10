import { type } from '../type';

/**
 * The typography scale, checked for the properties that give a reader
 * hierarchy — not for taste.
 *
 * The app had twenty-eight font sizes and no tokens, and 615 of its weights
 * were 700 or heavier against 43 that were not. Each assertion below is one of
 * the two failures that produced: steps too close to distinguish, and emphasis
 * applied so widely it stopped meaning anything.
 */
describe('typography scale', () => {
  const sizes = Object.values(type).map((t) => t.fontSize).sort((a, b) => a - b);

  it('separates each step enough to be read as a different level', () => {
    const distinct = [...new Set(sizes)];
    for (let i = 1; i < distinct.length; i++) {
      // A single point apart is a difference nobody perceives; it only makes
      // the app look assembled rather than designed.
      expect(distinct[i] - distinct[i - 1]).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps body text comfortable on a phone at arm’s length', () => {
    expect(type.body.fontSize).toBeGreaterThanOrEqual(15);
    // The floor, and it applies to everything — a caption is still read.
    //
    // This once also required bodySmall to be at least 13, which was left over
    // from a draft with three prose sizes inside three points. Secondary prose
    // and captions are deliberately the same size now; the weight is what
    // separates them. Asserting 13 would have been asserting the draft.
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });

  it('gives body and captions a normal weight, so emphasis can mean something', () => {
    for (const token of [type.body, type.bodySmall, type.caption] as const) {
      expect(Number(token.fontWeight)).toBeLessThanOrEqual(400);
    }
  });

  it('keeps heavy weights to the few things that lead', () => {
    const heavy = Object.values(type).filter((t) => Number(t.fontWeight) >= 700);
    // Display, the two top headings and the two stat tokens. Anything more and
    // the page has no quiet ground for them to stand against.
    expect(heavy.length).toBeLessThanOrEqual(5);
  });

  it('gives every token a line height that is not cramped', () => {
    for (const [name, token] of Object.entries(type)) {
      const ratio = token.lineHeight / token.fontSize;
      expect(ratio).toBeGreaterThanOrEqual(1.15);
      // And not so airy that a paragraph stops reading as one block.
      expect(ratio).toBeLessThanOrEqual(1.55);
      expect(name).toBeTruthy();
    }
  });

  it('aligns numbers in a column', () => {
    // Without tabular figures a list of amounts shifts as digits change, which
    // is the difference between a ledger and a list.
    expect(type.stat.fontVariant).toContain('tabular-nums');
    expect(type.statSmall.fontVariant).toContain('tabular-nums');
  });

  it('tightens tracking as size grows, and never on small text', () => {
    expect(type.display.letterSpacing).toBeLessThan(0);
    expect(type.h1.letterSpacing).toBeLessThan(0);
    // Negative tracking on body-sized text costs legibility for nothing.
    expect(type.body).not.toHaveProperty('letterSpacing');
  });
});

import { palette } from '../theme';

/**
 * The brand colour, pinned against the assets it has to match.
 *
 * The app icon, the splash background and the website are all drawn in these
 * two values. They live in the palette so that the eventual repaint has one
 * place to read from, and so nobody re-derives them by eye from a screenshot.
 */
describe('brand identity', () => {
  it('matches the mark the icon and splash are drawn in', () => {
    /*
      These have moved twice. First when the mark was chosen — orange leading,
      red emphasising. Then on 10 Sep 2026, when the whole product moved to a
      deep green and a mint.

      This test earned its place on that second move: the palette changed and
      the six PNGs in assets/images were still red, and this is what said so.
      `scripts/render-icon.py` now READS these values out of theme.ts rather
      than repeating them, so the assets cannot fall behind the palette again —
      but the assertion stays, because a script can be edited too.
    */
    expect(palette.brand).toBe('#A8E6C0');
    expect(palette.brandStrong).toBe('#158A5C');
    expect(palette.brandInk).toBe('#0E1A14');
  });

  it('keeps the two brand colours far enough apart to read as two', () => {
    // The mark depends on it: two blocks a shade apart read as one smudge at
    // icon size, which is what the first draft of this mark did.
    const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const [a, b] = [hex(palette.brand), hex(palette.brandStrong)];
    const distance = Math.hypot(...a.map((v, i) => v - b[i]));
    expect(distance).toBeGreaterThan(40);
  });

  /**
   * This asserted the opposite until the repaint.
   *
   * It read `expect(palette.primary).not.toBe(palette.brand)` and said so in
   * its own comment: not a claim that the app was painted right, a marker that
   * it was not, and the thing that would have to change on the day it was. It
   * failed on that day, which is the only job it had.
   */
  it('paints the app in the brand', () => {
    expect(palette.primary).toBe(palette.brand);
  });

  /**
   * The label on a filled primary control.
   *
   * The old primary was a purple dark enough for white text; orange is not.
   * A light label on the fill measures 2.31:1, below even the large-text bar.
   */
  it('gives the primary fill a label that can be read on it', () => {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const contrast = (a: string, b: string) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };

    expect(contrast(palette.onPrimary, palette.primary)).toBeGreaterThanOrEqual(4.5);
    // And the fill still has to separate from the page behind it.
    expect(contrast(palette.primary, palette.bg)).toBeGreaterThanOrEqual(3);
  });
});
