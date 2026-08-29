import * as Haptics from 'expo-haptics';
import { type ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle, useSharedValue, withSpring,
} from 'react-native-reanimated';

import { pressScale, spring } from '@/constants/motion';
import { useReducedMotion } from './useReducedMotion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A control that answers the finger.
 *
 * ── Why this is not decoration ─────────────────────────────────────────
 *
 * On a slow connection the gap between a tap and anything happening is where
 * people tap again — which is how a payout gets requested twice. A press that
 * responds in ninety milliseconds says *received* before the network has said
 * anything, and that is worth more than it looks.
 *
 * A spring rather than a duration, because the interruption behaviour is the
 * point: a finger that lifts early should be tracked, not waited out.
 */
export function PressableScale({
  children,
  style,
  haptic = 'light',
  scale = true,
  disabled,
  onPress,
  accessibilityRole,
  ...rest
}: PressableProps & {
  /**
   * Optional, because a pressable is not always a container.
   *
   * Required at first, which broke on a colour swatch — an empty pressable
   * whose whole content is its background. Pressable itself has never needed
   * children, and a primitive stricter than the thing it wraps is one people
   * work around.
   */
  children?: ReactNode;
  /**
   * Accepts anything a Pressable would.
   *
   * Typed as ViewStyle first, which made it not quite a drop-in replacement:
   * real call sites pass arrays with conditional entries, and a primitive the
   * caller has to work around is one they stop reaching for.
   */
  style?: StyleProp<ViewStyle>;
  /** `none` for destructive actions, which get their own confirmation instead. */
  haptic?: 'light' | 'medium' | 'none';
  /**
   * Set false on a pressable that contains other pressables.
   *
   * A parent's onPressIn fires when the finger lands anywhere inside it,
   * including on a button of its own — so a card wrapping a "Retry" button
   * scaled the whole card *and* the button, two things moving for one tap.
   *
   * The rule is that only the innermost thing under the finger should move. The
   * card still responds to a tap on itself; it just stops competing with its own
   * controls. Haptics are unaffected, because the inner control owns those.
   */
  scale?: boolean;
}) {
  const reduced = useReducedMotion();
  const held = useSharedValue(0);

  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - held.value * (1 - pressScale) }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      /*
       * Say what this is, not just what it says.
       *
       * react-native-web gives a Pressable `tabIndex=0` and nothing else: no
       * role. So every control built on this — which is most of them — reached
       * a screen reader as focusable text. Measured across eight creator
       * screens: 198 operable controls, 25 of them carrying a role. A person
       * using VoiceOver heard "Send Application" and was not told it could be
       * pressed.
       *
       * Only when there is an onPress, because this is also used as a plain
       * container (a colour swatch, a card that wraps its own buttons), and
       * calling those buttons would be its own lie. A caller that knows better
       * — a link, a tab, a switch — still wins, because their value arrives
       * here and is used in place of the default.
       */
      accessibilityRole={accessibilityRole ?? (onPress ? 'button' : undefined)}
      disabled={disabled}
      onPressIn={() => {
        // Reduced motion means no scale, but the haptic still fires — it is
        // feedback, not animation, and it is the part that carries on a screen
        // somebody may not be watching closely.
        if (!reduced && scale) held.value = withSpring(1, spring.press);
        if (haptic !== 'none' && !disabled) {
          Haptics.impactAsync(
            haptic === 'medium'
              ? Haptics.ImpactFeedbackStyle.Medium
              : Haptics.ImpactFeedbackStyle.Light,
          ).catch(() => {
            // A device without a taptic engine is not an error worth surfacing.
          });
        }
      }}
      onPressOut={() => {
        held.value = withSpring(0, spring.press);
      }}
      onPress={onPress}
      style={[style, animated, disabled ? { opacity: 0.5 } : null]}
    >
      {children}
    </AnimatedPressable>
  );
}
