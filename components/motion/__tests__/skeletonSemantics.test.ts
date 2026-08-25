import { group } from '../skeletonSemantics';

/**
 * Which piece of a skeleton speaks to a screen reader.
 *
 * ── Why this tests a function and not a render ─────────────────────────
 *
 * These components use Reanimated, whose native side will not load in this
 * runner — its shipped mock does not cover the version here either. So the
 * decision is extracted and tested directly rather than asserted through a
 * tree that cannot be built. That is a narrower test than rendering, and it is
 * honest about being one.
 *
 * The defect it pins: every bar was a `progressbar` labelled "Loading", so a
 * six-row list announced it nineteen times — once per bar plus the container.
 * A screen reader user heard the word nineteen times and learned it once.
 */
describe('who announces the wait', () => {
  it('announces once when nothing above is doing it', () => {
    const props = group(undefined);
    expect(props).toMatchObject({ accessibilityRole: 'progressbar', accessibilityLabel: 'Loading' });
  });

  it('goes quiet when a parent announces on its behalf', () => {
    const props = group(true);
    expect(props).toMatchObject({
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
    expect(props).not.toHaveProperty('accessibilityRole');
  });

  it('never both announces and hides', () => {
    // The two states are exclusive: a node that is hidden cannot also be the
    // thing being read out.
    for (const silent of [true, false, undefined]) {
      const props = group(silent) as Record<string, unknown>;
      const announces = 'accessibilityRole' in props;
      const hidden = 'accessibilityElementsHidden' in props;
      expect(announces).not.toBe(hidden);
    }
  });

  it('hides rather than relabelling, so nothing is read as an empty box', () => {
    expect(group(true)).not.toHaveProperty('accessibilityLabel');
  });
});
