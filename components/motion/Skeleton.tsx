import { useEffect } from 'react';
import { type DimensionValue, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';

import { alpha, palette, radius, spacing } from '@/constants/theme';
import { duration } from '@/constants/motion';
import { easing } from './easing';
import { group } from './skeletonSemantics';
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

    /**
     * An infinite repeat has to be cancelled.
     *
     * A skeleton unmounts the moment its content arrives, which on a list is
     * every row at once. Without this the loop is left for the runtime to
     * collect, and a screen opened and closed repeatedly accumulates them.
     */
    return () => cancelAnimation(pulse);
  }, [pulse, reduced]);

  const animated = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.View
      style={[s.base, { width, height }, style, animated]}
      /**
       * Hidden from assistive technology, deliberately.
       *
       * Each of these was a `progressbar` labelled "Loading", so a six-row
       * SkeletonList announced it nineteen times — once per bar, plus the
       * container. A screen reader user heard the word nineteen times and
       * learned it once.
       *
       * The container says it instead. These are decoration for that statement.
       */
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/** A stack of lines, for text that has not arrived. The last is short, as text is. */
export function SkeletonText({ lines = 3, style, silent }: { lines?: number; style?: ViewStyle; silent?: boolean }) {
  return (
    <View {...group(silent)} style={[{ gap: spacing.sm }, style]}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={i === lines - 1 ? '60%' : '100%'} height={12} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: palette.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  base: {
    backgroundColor: alpha(palette.text, 0.07),
    borderRadius: radius.sm,
  },
});

/**
 * A placeholder shaped like a row with an avatar and two lines of text.
 *
 * ── Why the numbers are hardcoded here ─────────────────────────────────
 *
 * A skeleton of the wrong shape is worse than a spinner: the screen rearranges
 * itself under the reader's eye when the real content lands. So the geometry
 * has to match, and it is taken from the row it stands in for — a 44pt circular
 * avatar, a 14pt name, an 11pt line under it — rather than guessed at.
 *
 * That is also why this takes the sizes as props with those defaults: a list
 * whose rows are a different shape should pass its own, not reuse these because
 * they are convenient.
 */
export function SkeletonRow({
  avatar = 44,
  /**
   * Defaults to a circle, because most rows use one — but not all do.
   *
   * The notification row's icon is a 44pt box with a 15pt radius, and the first
   * version of this hardcoded `avatar / 2`. A primitive stricter than the rows
   * it stands in for is one that gets worked around instead of used, which is
   * the third time that has come up today.
   */
  avatarRadius,
  lines = [14, 11],
  padding = spacing.lg,
  gap = spacing.md,
  style,
  silent,
}: {
  avatar?: number;
  avatarRadius?: number;
  /** Heights of the text lines, in the order they appear. */
  lines?: number[];
  padding?: number;
  gap?: number;
  style?: ViewStyle;
  /** Set by a parent that announces the wait on this row's behalf. */
  silent?: boolean;
}) {
  return (
    <View
      {...group(silent)}
      style={[{ flexDirection: 'row', alignItems: 'center', padding, gap }, style]}
    >
      <Skeleton
        width={avatar}
        height={avatar}
        style={{ borderRadius: avatarRadius ?? avatar / 2 }}
      />
      <View style={{ flex: 1, gap: 6 }}>
        {lines.map((h, i) => (
          // The first line is a name and the rest are metadata, which is
          // shorter — a stack of equal bars reads as a paragraph, not a row.
          <Skeleton key={i} width={i === 0 ? '55%' : '35%'} height={h} />
        ))}
      </View>
    </View>
  );
}

/** The same row, repeated. Enough to fill a screen and no more. */
export function SkeletonList({ rows = 6, ...row }: { rows?: number } & Parameters<typeof SkeletonRow>[0]) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <SkeletonRow key={i} {...row} silent />
      ))}
    </View>
  );
}

/**
 * A card placeholder: avatar, two lines, then two full-width lines beneath.
 *
 * Ported from `components/Skeleton.tsx`, which existed before the motion layer
 * and which I duplicated without noticing — two skeleton systems, exactly the
 * problem the dead Colors.ts turned out to be, and this one was mine.
 *
 * The shapes came from there because they are in use and correct. The animation
 * comes from here because that version pulsed on the JS thread and did not read
 * the reduce-motion setting.
 */
export function SkeletonCard({ style, silent }: { style?: ViewStyle; silent?: boolean }) {
  return (
    <View {...group(silent)} style={[s.card, style]}>
      <View style={s.row}>
        <Skeleton width={44} height={44} style={{ borderRadius: 14 }} />
        <View style={{ flex: 1, gap: 6 }}>
          <Skeleton width="60%" height={14} />
          <Skeleton width="40%" height={10} />
        </View>
      </View>
      <Skeleton width="100%" height={12} style={{ marginTop: spacing.md }} />
      <Skeleton width="80%" height={12} style={{ marginTop: 6 }} />
    </View>
  );
}

/** A metric tile: icon, figure, then a label and a change indicator. */
export function SkeletonMetric({ style, silent }: { style?: ViewStyle; silent?: boolean }) {
  return (
    <View {...group(silent)} style={[s.card, style]}>
      <Skeleton width={36} height={36} style={{ borderRadius: 12 }} />
      <Skeleton width="50%" height={22} style={{ marginTop: spacing.md }} />
      <View style={[s.row, { marginTop: 6 }]}>
        <Skeleton width="40%" height={10} />
        <Skeleton width="25%" height={10} />
      </View>
    </View>
  );
}
