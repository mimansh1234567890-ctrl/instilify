/**
 * Which piece of a skeleton speaks to a screen reader.
 *
 * Its own file, with no Reanimated import, so the decision can be tested. The
 * components cannot be rendered in this runner — Reanimated's native side does
 * not load and its shipped mock does not cover the version here — and a rule
 * nothing can exercise is a rule that drifts.
 */
export function group(silent: boolean | undefined) {
  return silent
    ? ({
        accessibilityElementsHidden: true,
        importantForAccessibility: 'no-hide-descendants',
      } as const)
    : ({ accessibilityRole: 'progressbar', accessibilityLabel: 'Loading' } as const);
}
