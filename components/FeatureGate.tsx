import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { palette , radius, spacing} from '@/constants/theme';
import { Feature, FEATURE_REASONS, isEnabled } from '@/lib/features';

/**
 * Stands in front of a feature that has no backend yet.
 *
 * Deliberately *not* a polished "coming soon" screen. A convincing shell is
 * what made 57 screens indistinguishable from finished ones — the point here is
 * to look plainly unfinished, say why in one honest sentence, and offer the way
 * back. Nothing on this screen is interactive except leaving it, because there
 * is nothing behind it to interact with.
 */
export function FeatureGate({ feature, children }: { feature: Feature; children: ReactNode }) {
  if (isEnabled(feature)) return <>{children}</>;
  return <NotBuiltYet feature={feature} />;
}

function NotBuiltYet({ feature }: { feature: Feature }) {
  const router = useRouter();
  return (
    <View style={s.container}>
      <View style={s.badge}>
        <Ionicons name="construct-outline" size={20} color={palette.textDim} />
        <Text style={s.badgeText}>Not built yet</Text>
      </View>
      <Text style={s.reason}>{FEATURE_REASONS[feature]}</Text>
      <Text style={s.note}>
        It is switched off rather than showing numbers that would not be real.
      </Text>
      <TouchableOpacity onPress={() => router.back()} style={s.back} accessibilityRole="button">
        <Text style={s.backText}>Go back</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: spacing.md,
    backgroundColor: palette.bg,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.borderStrong,
  },
  badgeText: { color: palette.textDim, fontSize: 13, fontWeight: '600' },
  reason: { color: palette.text, fontSize: 16, lineHeight: 24, textAlign: 'center', marginTop: spacing.sm },
  note: { color: palette.textDim, fontSize: 13, lineHeight: 20, textAlign: 'center' },
  back: { marginTop: spacing.lg, paddingVertical: 10, paddingHorizontal: spacing.xl },
  backText: { color: palette.primary, fontSize: 15, fontWeight: '600' },
});
