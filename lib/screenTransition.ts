/**
 * Which transition a screen change should use.
 *
 * Extracted from the layout so the rule can be tested without rendering a
 * navigator. It is one line, and it is the line that decides how the app's most
 * frequent animation behaves.
 */
export type ScreenTransition = 'slide_from_right' | 'fade';

/**
 * `fade` rather than `none` when motion is reduced.
 *
 * The setting asks for less movement, not for less feedback. A screen that
 * simply appears, with nothing marking the change, is disorienting — and on a
 * product where one screen holds money and the next holds a contract, knowing
 * that the screen changed matters.
 */
export function screenTransition(reducedMotion: boolean): ScreenTransition {
  return reducedMotion ? 'fade' : 'slide_from_right';
}
