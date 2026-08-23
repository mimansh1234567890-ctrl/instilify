import { useEffect } from 'react';
import { type DimensionValue, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';

import { alpha, palette, radius } from '@/constants/theme';
import { duration } from '@/constants/motion';
import { easing } from './easing';
import { useReducedMotion } from './useReducedMotion';

/**
 * The shape of what is coming, while it is coming.
 *
 * ── Why not a spinner ──────────────────────────────────────────────────
 *
 * A spinner says "wait" and nothing else. A skeleton says what the answer will
 * look like, so the layout does not jump when it arrives and the wait feels
 * shorter than it is — the same number of milliseconds, read differently.
 *
 * It must match what replaces it. A skeleton of the wrong shape is worse than a
 * spinner, because the screen then rearranges itself under the reader's eye.
 */
export function Skeleton({
  width = '100%',
  height = 16,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  style?: ViewStyle;
}) {
  const reduced = useReducedMotion();
  const pulse = useSharedValue(0.5);

  useEffect(() => {
    if (reduced) {
      // Still visibly a placeholder, just not moving. A pulse in someone's
      // peripheral vision is exactly what reduced motion is asking to stop.
      pulse.value = 0.5;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: duration.slow * 2, easing: easing.inOut }),
        withTiming(0.5, { duration: duration.slow * 2, easing: easing.inOut }),
      ),
      -1,
      false,
    );
  }, [pulse, reduced]);

  const animated = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.View
      style={[s.base, { width, height }, style, animated]}
      // Announced as one thing, so a screen reader says "loading" rather than
      // reading out a dozen empty boxes.
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
    />
  );
}

/** A stack of lines, for text that has not arrived. The last is short, as text is. */
export function SkeletonText({ lines = 3, style }: { lines?: number; style?: ViewStyle }) {
  return (
    <View style={[{ gap: 8 }, style]}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={i === lines - 1 ? '60%' : '100%'} height={12} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  base: {
    backgroundColor: alpha(palette.text, 0.07),
    borderRadius: radius.sm,
  },
});
