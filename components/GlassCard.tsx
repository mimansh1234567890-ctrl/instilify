import { type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { palette , radius, spacing} from '@/constants/theme';

type Props = {
  children: ReactNode;
  style?: ViewStyle;
  /** If true, removes the shadow for flat nesting inside other glass cards. */
  flat?: boolean;
};

/**
 * Premium glassmorphism card with frosted-glass effect.
 * Uses a semi-transparent background + border + shadow to create depth.
 */
export function GlassCard({ children, style, flat = false }: Props) {
  return (
    <View style={[s.card, !flat && s.shadow, style]}>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: radius.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: palette.border,
    overflow: 'hidden',
  },
  shadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 24,
    elevation: 8,
  },
});
