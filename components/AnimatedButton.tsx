import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  Text,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

import { alpha, gradients, palette , spacing} from '@/constants/theme';

type Variant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  size?: 'sm' | 'md' | 'lg';
};

const GRADIENT_MAP: Record<string, readonly [string, string, ...string[]]> = {
  primary: gradients.primary,
  danger: ['#ff4757', '#ff6b81'] as const,
};

/**
 * Premium animated button with spring press effect + haptic feedback.
 * Supports 5 variants, 3 sizes, loading state, and optional icon.
 */
export function AnimatedButton({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  fullWidth = true,
  size = 'md',
}: Props) {
  const scale = useRef(new Animated.Value(1)).current;

  const pressIn = () => {
    Animated.spring(scale, { toValue: 0.96, tension: 200, friction: 10, useNativeDriver: true }).start();
  };

  const pressOut = () => {
    Animated.spring(scale, { toValue: 1, tension: 200, friction: 10, useNativeDriver: true }).start();
  };

  const handlePress = () => {
    if (disabled || loading) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onPress();
  };

  const heights = { sm: 42, md: 52, lg: 58 };
  const fontSizes = { sm: 13, md: 15, lg: 16 };
  const h = heights[size];
  const fs = fontSizes[size];

  const isGradient = variant === 'primary' || variant === 'danger';
  const gradientColors = GRADIENT_MAP[variant] || gradients.primary;

  const content = (
    <View style={s.inner}>
      {loading ? (
        <ActivityIndicator color={isGradient || variant === 'secondary' ? '#fff' : palette.primary} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={fs + 2} color={isGradient ? '#fff' : variant === 'outline' || variant === 'ghost' ? palette.primary : '#fff'} />}
          <Text
            style={[
              s.label,
              { fontSize: fs },
              isGradient && s.labelWhite,
              variant === 'secondary' && s.labelWhite,
              variant === 'outline' && { color: palette.primary },
              variant === 'ghost' && { color: palette.primary },
              variant === 'danger' && s.labelWhite,
            ]}>
            {label}
          </Text>
        </>
      )}
    </View>
  );

  return (
    <TouchableWithoutFeedback onPressIn={pressIn} onPressOut={pressOut} onPress={handlePress} disabled={disabled || loading}>
      <Animated.View
        style={[
          { transform: [{ scale }], opacity: disabled ? 0.5 : 1 },
          fullWidth && { width: '100%' as any },
        ]}>
        {isGradient ? (
          <LinearGradient
            colors={gradientColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[s.btn, { minHeight: h, borderRadius: h / 3.2 }]}>
            {content}
          </LinearGradient>
        ) : (
          <View
            style={[
              s.btn,
              { minHeight: h, borderRadius: h / 3.2 },
              variant === 'secondary' && { backgroundColor: palette.primary },
              variant === 'outline' && { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: alpha(palette.primary, 0.3) },
              variant === 'ghost' && { backgroundColor: alpha(palette.primary, 0.06) },
            ]}>
            {content}
          </View>
        )}
      </Animated.View>
    </TouchableWithoutFeedback>
  );
}

const s = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  label: { fontWeight: '700' },
  labelWhite: { color: '#fff' },
});
