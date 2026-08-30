import { Platform } from 'react-native';

/**
 * Takes the previous screen out of the keyboard's reach.
 *
 * expo-router keeps a screen mounted after you navigate away from it. On web
 * that screen collapses to zero pixels but stays in the document, and every
 * control on it stays in the tab order — so tabbing through /contacts walks
 * into the home screen's tab bar and quick actions, none of which are on
 * screen. Measured on /contacts, /milestones and /tags-segments: 27
 * zero-sized focusable elements each, and the Tab walk reached one of them.
 *
 * React Navigation does not mark those containers — no aria-hidden, no inert,
 * no distinguishing class — so there is nothing for CSS to select. This finds
 * them by the one thing that is true of them: they are a direct child of the
 * router's container and they have no height.
 *
 * `inert` is exactly the right tool: it removes a subtree from the tab order
 * and from the accessibility tree without touching how it paints, and it is
 * reversed the moment the screen has a size again.
 *
 * Web only. On native the framework unmounts or freezes these itself.
 */
export function inertOffscreenScreens(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;

  const root = document.getElementById('root');
  if (!root) return;

  const walk = (node: Element, depth: number): void => {
    if (depth > 6) return;
    for (const child of Array.from(node.children)) {
      const el = child as HTMLElement;
      // getBoundingClientRect rather than offsetHeight: a flex child collapsed
      // to zero still reports a layout box.
      const collapsed = el.getBoundingClientRect().height === 0;
      /* `matches` as well as `querySelector`: a zero-sized element can be the
         focusable itself rather than a container holding one, and a leaf like
         that is exactly what the Tab walk kept landing on. */
      const CONTROLS = '[tabindex="0"], button, a[href], input, select, textarea';
      const holdsControls = el.matches(CONTROLS) || el.querySelector(CONTROLS) !== null;

      if (collapsed && holdsControls) {
        if (!el.hasAttribute('inert')) el.setAttribute('inert', '');
        continue; // its subtree is handled
      }
      if (el.hasAttribute('inert') && !collapsed) el.removeAttribute('inert');
      walk(el, depth + 1);
    }
  };

  walk(root, 0);
}
