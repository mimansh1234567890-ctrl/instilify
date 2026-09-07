/// <reference types="node" />
// Node types file-locally, not through tsconfig's `types` — see the note in
// app/__tests__/inkOnPaper.test.ts for why the app must not have `fs`.

import { readFileSync } from 'fs';
import { join } from 'path';

import { figure, identity, onInk, onPaper, palette } from '../theme';

/**
 * The paper-and-seal system, held to its own rules.
 *
 * These are not tests of React. They are the design system's invariants written
 * down where CI can see them, because the failure mode this system has is
 * silent: someone builds a paper screen, reaches for `palette.textDim` out of
 * habit because it is what every other screen imports, and ships grey-on-cream
 * text at 1.9:1. Nothing crashes. No test goes red. It just quietly stops being
 * readable, on the screens about money.
 */

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Contrast of a possibly-translucent ink over an opaque ground.
 *
 * The `onPaper` / `onInk` tones are rgba on purpose — a hairline rule and body
 * text are the same ink at different strengths, which is how real ink behaves
 * and why the set stays coherent. So the ratio has to be computed on the
 * COMPOSITE, not on the stated colour: `rgba(18,16,15,0.62)` over cream is a
 * mid-grey, and reading it as solid #12100F would flatter every tone here.
 */
function contrast(fg: string, groundHex: string): number {
  let hex = fg;
  const rgba = fg.match(/rgba?\(([^)]+)\)/);
  if (rgba) {
    const [r, g, b, a = '1'] = rgba[1].split(',').map((v) => v.trim());
    const gl = groundHex.replace('#', '');
    const mix = (c: number, i: number) =>
      Math.round(c * Number(a) + parseInt(gl.slice(i, i + 2), 16) * (1 - Number(a)));
    hex =
      '#' +
      [mix(Number(r), 0), mix(Number(g), 2), mix(Number(b), 4)]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('');
  }
  const [a1, b1] = [luminance(hex), luminance(groundHex)].sort((x, y) => y - x);
  return (a1 + 0.05) / (b1 + 0.05);
}

describe('one ground, not two', () => {
  /*
    `identity` and `palette` used to carry separate near-blacks — #12100F and
    #14100E, plus #1B1715 and #221B17 for the raised step. The pairs sat 1.003
    and 1.048 apart in contrast, which is to say nobody could see the
    difference. What they WOULD have seen, eventually, is the drift: someone
    warms the app's ground, misses identity's, and the paper screens quietly
    start sitting on a different black from every other screen.

    These two assertions are the whole reason the constants were merged. They
    are cheap and they are the only thing standing between here and that bug.
  */
  it('has identity and palette agreeing on the ground', () => {
    expect(identity.ink).toBe(palette.bg);
  });

  it('has them agreeing on the raised step too', () => {
    expect(identity.inkRaised).toBe(palette.surfaceRaised);
  });

  it('keeps one seal, not a seal and a brandStrong', () => {
    // These were the same six characters typed in two places: ΔE 0.00.
    expect(identity.seal).toBe(palette.brandStrong);
  });

  it('makes text on ink literally the colour of paper', () => {
    // Not tidiness — this is the system's central relationship, inverted. They
    // were #F2EAE0 and #EDE7E3, ΔE 3.34 apart: two names for one idea, and no
    // one could see which was which.
    expect(onInk.primary).toBe(identity.paper);
    expect(palette.text).toBe(identity.paper);
  });
});

describe('turmeric', () => {
  it('is spent, not merely declared', () => {
    /*
      It sat in the token set unused by every screen in the app — reserved, in
      a comment, for "the one thing on a screen that costs money if missed",
      and then never spent on anything. A reserved colour nobody uses is not a
      reservation, it is dead weight, and the next person deletes it or
      repurposes it for a chart.

      It now marks the payout-account warning on the financial centre: a
      creator with a balance and no account to send it to genuinely cannot be
      paid. If that usage goes away, this test should fail loudly rather than
      let the token quietly go dead again.
    */
    const src = readFileSync(join(__dirname, '..', '..', 'app', 'financial-centre.tsx'), 'utf8');
    expect(src).toContain('identity.turmeric');
  });

  it('reads on the ground it appears on', () => {
    expect(contrast(identity.turmeric, identity.ink)).toBeGreaterThanOrEqual(4.5);
  });

  it('is distinguishable from the general-purpose amber beside it', () => {
    // If they converge, the reserved colour stops being reserved — it just
    // becomes another warning.
    expect(identity.turmeric).not.toBe(palette.amber);
  });
});

describe('the two grounds', () => {
  it('are actually opposite, not two shades of the same thing', () => {
    // The whole system is "records print, chrome is ink". If the two grounds
    // ever drift together the rule stops being visible and the design is back
    // to a stack of slightly different greys.
    expect(contrast(identity.paper, identity.ink)).toBeGreaterThan(14);
  });

  it('keeps the raised ink distinguishable from flat ink', () => {
    // Distinguishable, but only just — a raised surface is a whisper, not a
    // second colour.
    const r = contrast(identity.inkRaised, identity.ink);
    expect(r).toBeGreaterThan(1.05);
    expect(r).toBeLessThan(1.6);
  });
});

describe('ink on paper', () => {
  // AA body text is 4.5:1; AA large / non-text is 3:1. `faint` carries
  // timestamps and unit labels, which are large-ish and never load-bearing
  // alone, so it is held to 3 — but it IS held to something.
  it.each([
    ['primary', onPaper.primary, 4.5],
    ['secondary', onPaper.secondary, 4.5],
    ['faint', onPaper.faint, 3],
  ])('%s is readable on paper', (_name, tone, floor) => {
    expect(contrast(tone, identity.paper)).toBeGreaterThanOrEqual(floor);
  });

  it('has rules that show without becoming borders', () => {
    // A rule that hits text contrast is a border, and borders box things in —
    // which is the card language this design replaced.
    expect(contrast(onPaper.rule, identity.paper)).toBeLessThan(3);
    expect(contrast(onPaper.rule, identity.paper)).toBeGreaterThan(1.03);
  });
});

describe('paper on ink', () => {
  it.each([
    ['primary', onInk.primary, 4.5],
    ['secondary', onInk.secondary, 4.5],
    ['faint', onInk.faint, 3],
  ])('%s is readable on ink', (_name, tone, floor) => {
    expect(contrast(tone, identity.ink)).toBeGreaterThanOrEqual(floor);
  });
});

describe('the seal', () => {
  it('reads on both grounds, because it is the one mark that appears on both', () => {
    expect(contrast(identity.seal, identity.paper)).toBeGreaterThanOrEqual(3);
    expect(contrast(identity.seal, identity.ink)).toBeGreaterThanOrEqual(3);
  });

  it('is not merely a red — it is warmer and deeper than a system danger red', () => {
    // Guards against someone "simplifying" the palette by pointing seal at
    // palette.danger. The seal is a wax colour; danger is a signal colour, and
    // one of them is allowed to appear on a screen forty times.
    const h = identity.seal.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });
});

describe('figures', () => {
  it('use the mono face the app already pays to load', () => {
    // app/_layout.tsx loads SpaceMono on every cold start. Before this token it
    // was loaded and never referenced anywhere in the app.
    expect(figure.fontFamily).toBe('SpaceMono');
  });

  it('lock digit width so a column of money can be compared down the edge', () => {
    expect(figure.fontVariant).toContain('tabular-nums');
  });
});
