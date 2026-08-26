import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { palette, radius, spacing } from '@/constants/theme';

/**
 * "We could not load this" — which is not the same as "there is nothing here".
 *
 * With the API blocked, /contacts read "0 Total · 0 In progress · 0 Never
 * contacted", /deal-tracker read "₹0 total pipeline", and /invoices read "No
 * invoices" — each indistinguishable from an account that genuinely has none.
 * The screens had caught the failure and shown a toast, which is gone in four
 * seconds, and then rendered their empty state.
 *
 * A creator whose connection has dropped should not be left to conclude their
 * pipeline is empty. Zero is a measurement; a failed request is an absence of
 * one, and they need different words.
 */
export function LoadFailed({
  what,
  onRetry,
}: {
  /** What could not be loaded, lowercase: "your contacts", "this invoice". */
  what: string;
  onRetry?: () => void;
}) {
  return (
    <View style={s.wrap}>
      <Ionicons name="cloud-offline-outline" size={38} color={palette.textGhost} />
      <Text style={s.title}>Couldn't load {what}</Text>
      <Text style={s.body}>
        This is a connection problem, not an empty account — nothing has been lost.
      </Text>
      {!!onRetry && (
        <PressableScale onPress={onRetry} style={s.retry} accessibilityRole="button">
          <Ionicons name="refresh" size={15} color={palette.onPrimary} />
          <Text style={s.retryText}>Try again</Text>
        </PressableScale>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  title: { color: palette.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  body: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    backgroundColor: palette.brand,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xxl,
    paddingVertical: spacing.md,
  },
  retryText: { color: palette.onPrimary, fontSize: 14, fontWeight: '700' },
});
