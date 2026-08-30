import { Platform, Text, type StyleProp, type TextStyle } from 'react-native';
import type { ReactNode } from 'react';

/**
 * The title of a screen, marked up as one.
 *
 * ── What this is not ──────────────────────────────────────────────────
 *
 * It is not `ScreenHeader`. Sixty-nine screens build their own header row —
 * a back control, the title, and one or two actions particular to that screen —
 * and replacing those with a shared header would be a rewrite of layouts that
 * work. What they were all missing is smaller than that: the title was a
 * `<Text>` and nothing more, so a screen reader had no heading to navigate by.
 * Measured across the running app: 98 of 108 routes offered zero headings.
 *
 * So this component is only the semantics. It takes the same style the screen
 * was already applying and changes nothing about how the title looks.
 *
 * ── Why it is a component and not two props ──────────────────────────
 *
 * react-native-web does not turn `accessibilityRole="header"` into anything a
 * browser exposes, so the web attributes have to be set directly — which means
 * a `Platform.OS` check at every call site. Sixty-seven of those is how one of
 * them ends up wrong.
 */
export function ScreenTitle({
  children,
  style,
  level = 1,
  numberOfLines,
  hidden,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  /**
   * For a screen whose name is only in the tab bar.
   *
   * The five tab screens open on a balance card, a list, a conversation —
   * none of them draws its own name, because the tab underneath already says
   * it. A tab is not a heading, so a screen reader arriving there by heading
   * navigation found nothing at all.
   *
   * Rendered at 1x1 with its overflow clipped rather than with `opacity: 0` or
   * `display: none`, both of which take it out of the accessibility tree along
   * with the pixels. This is the one case where invisible text is the honest
   * option: the name is already on screen, just not in a form that carries.
   */
  hidden?: boolean;
  /**
   * Almost always 1: this is the screen's own name, the top of its outline.
   * Raise it only where the screen genuinely sits inside another heading.
   */
  level?: 1 | 2;
  numberOfLines?: number;
}) {
  return (
    <Text
      style={hidden ? SR_ONLY : style}
      numberOfLines={numberOfLines}
      accessibilityRole="header"
      {...(Platform.OS === 'web' ? { role: 'heading', 'aria-level': level } : null)}>
      {children}
    </Text>
  );
}

/** Present to a screen reader, 1x1 and clipped on screen. */
const SR_ONLY = {
  position: 'absolute' as const,
  width: 1,
  height: 1,
  overflow: 'hidden' as const,
  top: 0,
  left: 0,
};
