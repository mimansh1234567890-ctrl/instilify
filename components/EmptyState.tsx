import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRef, useEffect } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';

type Props = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  actionLabel?: string;
  onAction?: () => void;
};

/**
 * Beautiful empty state with animated entrance.
 * Use whenever a list, feed, or section has no data.
 */
export function EmptyState({ icon, title, subtitle, actionLabel, onAction }: Props) {
  const scale = useRef(new Animated.Value(0.8)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, tension: 50, friction: 8, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 500, useNativeDriver: true }),
    ]).start();
  }, []);

  return (
    <Animated.View style={[s.container, { opacity, transform: [{ scale }] }]}>
      <View style={s.iconRing}>
        <LinearGradient
          colors={gradients.brand}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={s.iconCircle}>
          <Ionicons name={icon} size={32} color={palette.onPrimary} />
        </LinearGradient>
      </View>

      <Text style={s.title}>{title}</Text>
      <Text style={s.subtitle}>{subtitle}</Text>

      {!!actionLabel && onAction && (
        <TouchableOpacity onPress={onAction} activeOpacity={0.8} style={s.actionWrap}>
          <LinearGradient
            colors={gradients.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={s.actionBtn}>
            <Text style={s.actionText}>{actionLabel}</Text>
            <Ionicons name="arrow-forward" size={16} color={palette.onPrimary} />
          </LinearGradient>
        </TouchableOpacity>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 40,
  },
  iconRing: {
    width: 88,
    height: 88,
    borderRadius: 30,
    backgroundColor: alpha(palette.primary, 0.06),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xxl,
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: radius.xxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: palette.text,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  subtitle: {
    color: palette.textFaint,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: spacing.xxl,
  },
  actionWrap: { width: '100%', maxWidth: 220 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingVertical: 14,
  },
  actionText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
});
