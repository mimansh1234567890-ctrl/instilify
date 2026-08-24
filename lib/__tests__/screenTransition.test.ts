import { screenTransition } from '../screenTransition';

/**
 * The app's most frequent animation.
 *
 * Every screen push slid in from the right, unconditionally. The entrances
 * inside screens read the reduce-motion setting; the transitions between them
 * did not — and those happen on every navigation, so it was the larger gap of
 * the two.
 */
describe('screen transition', () => {
  it('slides normally', () => {
    expect(screenTransition(false)).toBe('slide_from_right');
  });

  it('fades when motion is reduced', () => {
    expect(screenTransition(true)).toBe('fade');
  });

  it('never removes the transition entirely', () => {
    // 'none' would be the obvious reading of "reduce motion" and the wrong one:
    // a screen that simply appears, with nothing marking the change, is
    // disorienting. The setting asks for less movement, not less feedback.
    expect(screenTransition(true)).not.toBe('none');
  });
});
