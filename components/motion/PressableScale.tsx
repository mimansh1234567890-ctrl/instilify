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
  disabled,
  onPress,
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
}) {
  const reduced = useReducedMotion();
  const held = useSharedValue(0);

  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - held.value * (1 - pressScale) }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={() => {
        // Reduced motion means no scale, but the haptic still fires — it is
        // feedback, not animation, and it is the part that carries on a screen
        // somebody may not be watching closely.
        if (!reduced) held.value = withSpring(1, spring.press);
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
