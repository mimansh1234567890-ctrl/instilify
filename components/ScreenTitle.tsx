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
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  /**
   * Almost always 1: this is the screen's own name, the top of its outline.
   * Raise it only where the screen genuinely sits inside another heading.
   */
  level?: 1 | 2;
  numberOfLines?: number;
}) {
  return (
    <Text
      style={style}
      numberOfLines={numberOfLines}
      accessibilityRole="header"
      {...(Platform.OS === 'web' ? { role: 'heading', 'aria-level': level } : null)}>
      {children}
    </Text>
  );
}
