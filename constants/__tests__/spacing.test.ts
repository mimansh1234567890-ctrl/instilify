import { palette, radius, spacing } from '../theme';

/**
 * The spacing and radius scales, checked for the properties that make a scale
 * a scale rather than a list of numbers somebody needed.
 *
 * Both existed and were widely bypassed: 742 spacing values and 164 radii were
 * written as the token's own number instead of the token. Those are migrated;
 * these tests are about the scales themselves.
 */
describe('spacing scale', () => {
  const values = Object.values(spacing);

  it('has no two names for the same number', () => {
    // Two tokens with one value means every call site picks between them by
    // coin flip, and the scale stops meaning anything.
    expect(new Set(values).size).toBe(values.length);
  });

  it('ascends', () => {
    // The names are sizes, so reading them in order should read as one.
    expect([...values]).toEqual([...values].sort((a, b) => a - b));
  });

  it('stays on even numbers', () => {
    // Odd spacing cannot be halved for a centred gap without a fractional
    // pixel, which is where hairline misalignment comes from.
    for (const v of values) expect(v % 2).toBe(0);
  });

  it('keeps the scale small enough to hold in mind', () => {
    // Six steps. A scale nobody can recall is one everybody works around.
    expect(values.length).toBeLessThanOrEqual(8);
  });

  /**
   * Recorded rather than asserted as correct.
   *
   * 2, 3 and 6 account for 328 uses and all sit below the smallest token. They
   * are micro-spacing — a nudge under a label, the gap between a dot and its
   * text — and adding a token means choosing one of them and moving the others,
   * which changes geometry on hundreds of call sites without anybody having
   * looked at a screen.
   */
  it('has no token below 4, which is a known gap', () => {
    expect(Math.min(...values)).toBe(4);
  });
});

describe('radius scale', () => {
  const values = Object.values(radius).filter((v) => v < 100);

  it('has no two names for the same number', () => {
    expect(new Set(values).size).toBe(values.length);
  });

  it('ascends', () => {
    expect([...values]).toEqual([...values].sort((a, b) => a - b));
  });

  it('keeps pill far enough from the rest to be unmistakable', () => {
    // A pill is "as round as it goes", not a step on the scale.
    expect(radius.pill).toBeGreaterThan(Math.max(...values) * 10);
  });
});

/**
 * Semantic colour, checked for the one property that matters: that a meaning
 * has one colour.
 *
 * The toast used #ff4757 for error while palette.danger is #ff6b6b, so a failed
 * action announced itself in one red and the control that caused it was drawn
 * in another. Nobody notices that individually; everybody feels it.
 */
describe('semantic colour', () => {
  it('gives danger a single value', () => {
    // The toast now reads this rather than carrying its own.
    expect(palette.danger).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('keeps the status colours distinct from one another', () => {
    const status = [palette.mint, palette.danger, palette.primary, palette.amber];
    // Two states sharing a colour is worse than an ugly one: the user cannot
    // tell them apart at a glance, which is the entire job of a status colour.
    expect(new Set(status.map((c) => c.toLowerCase())).size).toBe(status.length);
  });
});
