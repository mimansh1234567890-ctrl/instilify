import { identity, onInk, onPaper, palette } from '../theme';

/**
 * Contrast is a property of the tokens, so it is checked at the tokens.
 *
 * Auditing 114 screens by eye finds today's failures and none of tomorrow's.
 * Every colour in this app comes from `palette`, so measuring the palette
 * covers every screen at once — and keeps covering them.
 *
 * The failure this locks shut: `textFaint` and `textGhost` shipped at 3.45:1
 * and 2.15:1 on the worst ground, across 299 call sites including 111 input
 * placeholders.
 */

/** WCAG 2.1 relative luminance. */
function luminance(hex: string): number {
  const c = hex.replace('#', '');
  const channels = [0, 2, 4]
    .map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function ratio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * Composite a translucent ink over an opaque ground before measuring.
 *
 * The `onPaper` / `onInk` tokens are rgba deliberately: one ink at several
 * strengths is how real ink behaves, and it is why the set stays coherent. It
 * also means the token's stated colour is NOT the colour anyone sees — and it
 * means an alpha token does not travel for free between grounds. 60% paper
 * reads 6.22:1 on `bg` and 5.68:1 on `surfaceHigh`; measuring the literal
 * would miss that entirely and flatter every tone in the set.
 */
function over(fg: string, groundHex: string): string {
  const m = fg.match(/rgba?\(([^)]+)\)/);
  if (!m) return fg;
  const parts = m[1].split(',').map((v) => v.trim());
  const a = parts.length > 3 ? Number(parts[3]) : 1;
  const g = groundHex.replace('#', '');
  const mix = (c: number, i: number) =>
    Math.round(Number(c) * a + parseInt(g.slice(i * 2, i * 2 + 2), 16) * (1 - a));
  return (
    '#' +
    [mix(Number(parts[0]), 0), mix(Number(parts[1]), 1), mix(Number(parts[2]), 2)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/** Every ground the app paints text on. */
const GROUNDS = {
  bg: palette.bg,
  surface: palette.surface,
  surfaceRaised: palette.surfaceRaised,
  surfaceHigh: palette.surfaceHigh,
} as const;

/** Tokens that carry text a user is meant to read. AA is 4.5:1. */
const TEXT_TOKENS = ['text', 'textMuted', 'textDim', 'textFaint', 'textGhost'] as const;

/** Tokens used for meaningful non-text — icons, indicators. WCAG 1.4.11 is 3:1. */
const ACCENT_TOKENS = ['brand', 'primaryLight', 'primarySoft', 'mint', 'cyan', 'pink', 'amber', 'blue', 'indigo', 'danger'] as const;

describe('text tokens on every ground', () => {
  for (const token of TEXT_TOKENS) {
    for (const [name, ground] of Object.entries(GROUNDS)) {
      it(`${token} on ${name} meets AA`, () => {
        const r = ratio(palette[token], ground);
        // Reported as an object so a failure prints the measured ratio rather
        // than only "expected >= 4.5".
        expect({ token, ground: name, meets: r >= 4.5, ratio: Number(r.toFixed(2)) })
          .toMatchObject({ meets: true });
      });
    }
  }
});

describe('accent tokens on every ground', () => {
  for (const token of ACCENT_TOKENS) {
    for (const [name, ground] of Object.entries(GROUNDS)) {
      it(`${token} on ${name} meets the 3:1 non-text bar`, () => {
        expect(ratio(palette[token], ground)).toBeGreaterThanOrEqual(3);
      });
    }
  }
});

describe('the label on a filled primary control', () => {
  it('takes dark ink, because #EDE7E3 on the orange is 2.31:1', () => {
    expect(ratio(palette.text, palette.primary)).toBeLessThan(3);
    expect(ratio(palette.onPrimary, palette.primary)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('textDisabled', () => {
  it('is below AA, which is why it is only for disabled controls', () => {
    // Asserted rather than assumed: if someone lightens it into the legible
    // range this test fails and the comment above it stops being true.
    expect(ratio(palette.textDisabled, palette.surfaceRaised)).toBeLessThan(3);
  });
});

describe('where textDisabled is allowed to appear', () => {
  /**
   * WCAG exempts disabled controls from contrast, and nothing else. At 1.52:1
   * this token is unreadable, so every use has to be a control that is
   * genuinely disabled — not a quiet label, and not an icon.
   *
   * It was previously on five empty-state icons and the version string at the
   * foot of the profile screen, none of which are disabled controls. Those
   * moved to textDim. This list is what remains; a new entry needs a reason.
   */
  const ALLOWED: Record<string, string> = {
    'app/notifications.tsx': 'Mark all read, coloured only while unreadCount === 0 — a disabled control',
    'app/modal.tsx': 'the sheet drag handle — a decorative bar carrying no text',
  };

  it('appears nowhere else in the app', () => {
    // Same file-walking shape the other source guards use, so it needs no node
    // types and no shelling out.
    const fs = jest.requireActual<{
      readFileSync(p: string, encoding: string): string;
      readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
    }>('fs');

    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = `${dir}/${e.name}`;
        if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
        return /\.tsx$/.test(e.name) ? [full] : [];
      });

    const found = walk('app')
      .concat(walk('components'))
      .filter((f) => fs.readFileSync(f, 'utf8').includes('palette.textDisabled'))
      .sort();

    expect(found).toEqual(Object.keys(ALLOWED).sort());
  });
});

/**
 * The paper-and-seal tokens, held to exactly the same bar.
 *
 * These arrived after the palette and quietly ran a laxer policy for a while —
 * `onPaper.faint` at 3.24:1 and `onInk.faint` at 3.64:1, both carrying body
 * text at 8.5–13px. Neither is WCAG "large" at that size, so neither had any
 * business below 4.5:1. They are now the same ink as `secondary`, which is the
 * conclusion `palette.textFaint` had already reached on this same ground.
 *
 * Keeping them here rather than in `identity.test.ts` is the point: there is
 * one contrast policy in this app, and it lives in one file.
 */
const PAPER_TEXT = ['primary', 'secondary', 'faint'] as const;

describe('ink on paper', () => {
  for (const token of PAPER_TEXT) {
    it(`onPaper.${token} meets AA on paper`, () => {
      const r = ratio(over(onPaper[token], identity.paper), identity.paper);
      expect({ token, meets: r >= 4.5, ratio: Number(r.toFixed(2)) }).toMatchObject({ meets: true });
    });
  }

  it('has rules that show without becoming borders', () => {
    // Above 3:1 a rule stops separating rows and starts boxing them in, which
    // is the card language this design replaced.
    const r = ratio(over(onPaper.rule, identity.paper), identity.paper);
    expect(r).toBeLessThan(3);
    expect(r).toBeGreaterThan(1.03);
  });
});

describe('paper on ink, on every ink ground', () => {
  for (const token of PAPER_TEXT) {
    for (const [name, ground] of Object.entries(GROUNDS)) {
      it(`onInk.${token} meets AA on ${name}`, () => {
        const r = ratio(over(onInk[token], ground), ground);
        expect({ token, ground: name, meets: r >= 4.5, ratio: Number(r.toFixed(2)) })
          .toMatchObject({ meets: true });
      });
    }
  }
});

describe('the seal', () => {
  it('reads on both grounds, because it is the one mark that appears on both', () => {
    expect(ratio(identity.seal, identity.paper)).toBeGreaterThanOrEqual(3);
    expect(ratio(identity.seal, identity.ink)).toBeGreaterThanOrEqual(3);
  });
});

describe('turmeric', () => {
  it('meets AA on every ground, since it carries a sentence a creator must read', () => {
    for (const [name, ground] of Object.entries(GROUNDS)) {
      const r = ratio(identity.turmeric, ground);
      expect({ ground: name, meets: r >= 4.5, ratio: Number(r.toFixed(2)) })
        .toMatchObject({ meets: true });
    }
  });
});
