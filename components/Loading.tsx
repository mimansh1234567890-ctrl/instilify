import { ActivityIndicator, Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { palette } from '@/constants/theme';

/**
 * A wait, said out loud.
 *
 * react-native-web renders `ActivityIndicator` as an `<svg>` with no role and
 * no text, so a screen reader on a screen that is still loading is told
 * nothing at all — not that something is coming, and not which screen it is
 * on. Measured on /creator-score: while its request was in flight the page
 * offered zero controls, zero headings and no announcement.
 *
 * `role="status"` with `aria-live="polite"` announces the label when it
 * appears and again when it goes, which is the behaviour a live region is for.
 * Polite rather than assertive: a load is not an interruption.
 *
 * This is for a screen or a section that is waiting. A spinner *inside* a
 * button is a different thing — that button should carry `aria-busy` and keep
 * its own name, not announce itself as a separate status.
 */
export function Loading({
  label = 'Loading',
  size = 'large',
  color = palette.primary,
  style,
}: {
  /** What is being waited for. "Loading your wallet" beats "Loading". */
  label?: string;
  size?: 'small' | 'large';
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={style}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      {...(Platform.OS === 'web'
        ? { role: 'status', 'aria-live': 'polite', 'aria-label': label }
        : null)}>
      <ActivityIndicator size={size} color={color} />
    </View>
  );
}
