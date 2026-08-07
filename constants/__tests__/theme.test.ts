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
