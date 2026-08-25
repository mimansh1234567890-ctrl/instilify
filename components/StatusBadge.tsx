import { StyleSheet, Text, View } from 'react-native';

import { alpha, palette , radius, spacing} from '@/constants/theme';

type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const BADGE_STYLES: Record<BadgeVariant, { bg: string; text: string; dot: string }> = {
  success: { bg: alpha(palette.mint, 0.1), text: palette.mint, dot: palette.mint },
  warning: { bg: alpha(palette.amber, 0.1), text: palette.amber, dot: palette.amber },
  danger: { bg: alpha(palette.danger, 0.1), text: palette.danger, dot: palette.danger },
  info: { bg: alpha(palette.primary, 0.1), text: palette.primary, dot: palette.primary },
  neutral: { bg: alpha(palette.textFaint, 0.08), text: palette.textFaint, dot: palette.textGhost },
};

type Props = {
  label: string;
  variant?: BadgeVariant;
  showDot?: boolean;
  size?: 'sm' | 'md';
};

/**
 * Consistent status badge with optional live dot indicator.
 * Use for campaign status, user status, payment status, etc.
 */
export function StatusBadge({ label, variant = 'neutral', showDot = false, size = 'sm' }: Props) {
  const colors = BADGE_STYLES[variant];
  const isSmall = size === 'sm';

  return (
    <View style={[s.badge, { backgroundColor: colors.bg }, isSmall ? s.badgeSm : s.badgeMd]}>
      {showDot && <View style={[s.dot, { backgroundColor: colors.dot }]} />}
      <Text style={[s.label, { color: colors.text }, isSmall && s.labelSm]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.sm,
  },
  badgeSm: { paddingHorizontal: spacing.sm, paddingVertical: 3 },
  badgeMd: { paddingHorizontal: spacing.md, paddingVertical: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  label: { fontSize: 12, fontWeight: '700' },
  labelSm: { fontSize: 10 },
});
