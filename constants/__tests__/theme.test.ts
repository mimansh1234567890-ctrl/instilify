import { alpha, gradients, palette } from '../theme';

describe('alpha', () => {
  it('converts a 6-digit hex to rgba', () => {
    expect(alpha('#7c5cfc', 0.5)).toBe('rgba(124, 92, 252, 0.5)');
  });

  it('expands 3-digit shorthand', () => {
    expect(alpha('#fff', 1)).toBe('rgba(255, 255, 255, 1)');
    expect(alpha('#000', 0)).toBe('rgba(0, 0, 0, 0)');
  });

  it('accepts hex without the leading #', () => {
    expect(alpha('30e8bd', 0.12)).toBe('rgba(48, 232, 189, 0.12)');
  });

  it('handles every palette colour that is a hex value', () => {
    const hexes = Object.values(palette).filter((c) => c.startsWith('#'));
    expect(hexes.length).toBeGreaterThan(0);
    for (const hex of hexes) {
      expect(alpha(hex, 0.5)).toMatch(/^rgba\(\d{1,3}, \d{1,3}, \d{1,3}, 0\.5\)$/);
    }
  });
});

describe('gradients', () => {
  // LinearGradient's `colors` prop requires at least two stops; a one-colour
  // tuple is a type error that is easy to introduce by editing this table.
  it('every gradient has at least two stops', () => {
    for (const [name, stops] of Object.entries(gradients)) {
      expect(stops.length).toBeGreaterThanOrEqual(2);
      expect(name).toBeTruthy();
    }
  });

  it('every stop is a valid hex colour', () => {
    for (const stops of Object.values(gradients)) {
      for (const stop of stops) {
        expect(stop).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });
});

/**
 * The palette's own contract, checked in numbers.
 *
 * This class of defect has landed twice. The repaint from a purple primary to
 * an orange one changed which text colour works on a brand fill, and 122
 * labels stayed white on orange at 2.84:1 — below 4.5 and, at that size,
 * below 3. A later pass found five more: an unread pill, a bell badge on
 * `danger`, and three security buttons whose white sat on `blue` at 3.68:1.
 *
 * Both times the ratio was never computed, only judged by eye on a screen
 * where orange looks dark. So the ratios live here now: any future repaint
 * that breaks a pairing fails before it reaches a screen.
 */
describe('contrast', () => {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };

  const luminance = (hex: string) => {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };

  const ratio = (fg: string, bg: string) => {
    const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  };

  it('computes a ratio the way WCAG does', () => {
    // The two anchors of the scale, so a broken formula cannot pass silently.
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(ratio('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('puts readable body text on every surface', () => {
    for (const surface of [palette.bg, palette.surface, palette.surfaceRaised, palette.surfaceHigh]) {
      expect(ratio(palette.text, surface)).toBeGreaterThanOrEqual(4.5);
      // Muted text is still text someone has to read.
      expect(ratio(palette.textMuted, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps secondary text above the large-text floor', () => {
    // textDim and below are used for labels and hints, not body copy, so 3:1
    // is the bar — but they must not fall under it.
    for (const surface of [palette.bg, palette.surface, palette.surfaceRaised]) {
      expect(ratio(palette.textDim, surface)).toBeGreaterThanOrEqual(3);
      expect(ratio(palette.textFaint, surface)).toBeGreaterThanOrEqual(3);
    }
  });

  it('reads on a brand fill with the ink meant for it', () => {
    expect(ratio(palette.onPrimary, palette.brand)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(palette.onPrimary, palette.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it('does not let white pass as a label on a brand fill', () => {
    // The exact mistake, pinned: if a future palette makes this true, white
    // labels become correct and this test should be the thing that says so.
    expect(ratio('#ffffff', palette.brand)).toBeLessThan(4.5);
  });

  it('reads on a danger fill', () => {
    // The bell badge sits on `danger`. White measured 2.78:1 there.
    expect(ratio(palette.brandInk, palette.danger)).toBeGreaterThanOrEqual(4.5);
  });

  it('gives every gradient a first stop the brand ink reads on', () => {
    for (const [name, stops] of Object.entries(gradients)) {
      const first = stops[0];
      if (typeof first !== 'string' || !first.startsWith('#')) continue;
      const onInk = ratio(palette.onPrimary, first);
      const onText = ratio(palette.text, first);
      // One of the two must work, or the gradient has no legible label colour.
      expect(Math.max(onInk, onText)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
