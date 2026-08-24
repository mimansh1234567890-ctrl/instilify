import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { palette , radius} from '@/constants/theme';

/**
 * Shimmer placeholder that pulses while content loads.
 * Drop-in replacement for any content area.
 */
export function Skeleton({
  width = '100%',
  height = 16,
  borderRadius = 8,
  style,
}: {
  width?: number | string;
  height?: number;
  borderRadius?: number;
  style?: object;
}) {
  const opacity = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.7, duration: 800, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.3, duration: 800, useNativeDriver: true }),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, []);

  return (
    <Animated.View
      style={[
        {
          width: width as any,
          height,
          borderRadius,
          backgroundColor: palette.fill,
          opacity,
        },
        style,
      ]}
    />
  );
}

/** Card-shaped skeleton for list items */
export function SkeletonCard({ style }: { style?: object }) {
  return (
    <View style={[s.card, style]}>
      <View style={s.cardRow}>
        <Skeleton width={44} height={44} borderRadius={14} />
        <View style={{ flex: 1, gap: 6 }}>
          <Skeleton width="60%" height={14} />
          <Skeleton width="40%" height={10} />
        </View>
      </View>
      <Skeleton width="100%" height={12} style={{ marginTop: 12 }} />
      <Skeleton width="80%" height={12} style={{ marginTop: 6 }} />
    </View>
  );
}

/** Grid metric card skeleton */
export function SkeletonMetric({ style }: { style?: object }) {
  return (
    <View style={[s.metric, style]}>
      <Skeleton width={36} height={36} borderRadius={12} />
      <Skeleton width="50%" height={22} style={{ marginTop: 12 }} />
      <View style={[s.cardRow, { marginTop: 6 }]}>
        <Skeleton width="40%" height={10} />
        <Skeleton width="25%" height={10} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: palette.border,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  metric: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: palette.border,
  },
});
