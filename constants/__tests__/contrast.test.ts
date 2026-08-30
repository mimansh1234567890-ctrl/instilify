import { palette } from '../theme';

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
