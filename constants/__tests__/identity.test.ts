/// <reference types="node" />
// Node types file-locally, not through tsconfig's `types` — see the note in
// app/__tests__/inkOnPaper.test.ts for why the app must not have `fs`.

import { readFileSync } from 'fs';
import { join } from 'path';

import { figure, identity, onInk, palette } from '../theme';

/**
 * The paper-and-seal system's structural invariants.
 *
 * Three test files divide this system between them, and the split is worth
 * knowing before adding to any of them:
 *
 *   contrast.test.ts    — is every token READABLE, on every ground it lands on.
 *                         One contrast policy, one file, palette and paper
 *                         tokens alike.
 *   inkOnPaper.test.ts  — do the screens actually USE the right set. A source
 *                         scan, because the bug is a choice of token.
 *   this file           — is the system still ONE system. That every merged
 *                         constant stays merged, that the seal is still a wax
 *                         red and not a signal red, that a reserved colour is
 *                         still spent, that figures still wear the mono face.
 *
 * None of those three catches what the others catch, and the drift each guards
 * against is silent in a running app.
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
 * Contrast, used here only for the two structural checks below — that the
 * grounds are genuinely opposite, and that the raised step is a whisper rather
 * than a second colour. Readability lives in contrast.test.ts.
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



describe('the seal', () => {
  // Its contrast on both grounds lives in contrast.test.ts, with the rest of
  // this app's contrast policy. What belongs here is what it IS.
  it('is a colour of its own, not one of the status hues reused', () => {
    /*
      This asserted r > g > b — that the seal was a warm red — which stopped
      being true when the product moved to green. What the test was actually
      protecting is worth keeping: that nobody "simplifies" the palette by
      pointing the seal at `danger`, or at the mint used for every button.

      The seal is the one mark that appears on paper AND on ink, so it is
      pinned by the property that makes it possible rather than by its hue:
      it must clear 3:1 on both, and the mint does not — 1.27:1 on paper.
      contrast.test.ts holds the ratios; this holds the identity.
    */
    expect(identity.seal).not.toBe(palette.danger);
    expect(identity.seal).not.toBe(palette.primary);
    expect(identity.seal).not.toBe(palette.mint);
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
