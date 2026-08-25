import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';

function SubscriptionScreenContent() {
  const router = useRouter();


  /**
   * PRO is described here, not sold here.
   *
   * This screen offered "Instilify PRO — ₹1,999/month · RECOMMENDED" with an
   * Upgrade button wired to POST /account/subscription/upgrade. That route
   * does not exist anywhere in the server, and neither does GET
   * /account/subscription, so the screen always rendered its own fallback and
   * the button always ended in "Upgrade failed". There is a Subscription
   * model in the schema and no service, controller or endpoint touches it.
   *
   * The headline promise could not be kept even with a payment path: platform
   * fee is `feeBps` stored per escrow and read from PLATFORM_FEE_BPS, and
   * nothing in that calculation knows what tier anyone is on. "0% Platform
   * Fees" would have charged the fee anyway.
   *
   * The stated rate was wrong too — the screen said 10%; the default is 500
   * bps, which is 5%, and it is configurable per deployment. No endpoint
   * exposes it, so this screen no longer states a number it cannot know.
   */
  const PRO_FEATURES = [
    'Reduced platform fees on deals',
    'Unlimited AI caption and contract drafting',
    'Advanced audience demographics',
    'Competitor analysis and benchmarking',
    'Priority placement in brand search',
    'Custom domain for your bio link',
  ];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="close" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Upgrade</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        <View style={s.hero}>
          <Text style={s.heroTitle}>Instilify PRO</Text>
          <Text style={s.heroDesc}>
            A paid tier is being built. Here's what it's planned to include.
          </Text>
        </View>

        <View style={s.proCard}>
          <LinearGradient colors={[alpha(palette.brand, 0.12), alpha(palette.bg, 0)]} style={StyleSheet.absoluteFill} />

          <View style={s.proHeader}>
            <View>
              <Text style={s.proTitle}>Planned for PRO</Text>
              <Text style={s.proPeriod}>Pricing not set yet</Text>
            </View>
            <View style={s.badge}><Text style={s.badgeText}>COMING SOON</Text></View>
          </View>

          <View style={s.featuresList}>
            {PRO_FEATURES.map((f: string, i: number) => (
              <View key={i} style={s.featureRow}>
                <Ionicons name="ellipse-outline" size={16} color={palette.textDim} />
                <Text style={s.featureText}>{f}</Text>
              </View>
            ))}
          </View>

          {/* No purchase button: there is nothing behind it to charge, and the
              old one ended in "Upgrade failed" every time it was pressed. */}
          <View style={s.noteCard}>
            <Ionicons name="information-circle-outline" size={18} color={palette.textDim} />
            <Text style={s.noteText}>
              You're on the free plan. Nothing to pay, and nothing changes until
              we launch this properly.
            </Text>
          </View>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  hero: { padding: spacing.xl, alignItems: 'center' },
  heroTitle: { fontSize: 28, fontWeight: '900', color: palette.text, textAlign: 'center', marginBottom: spacing.sm },
  heroDesc: { fontSize: 14, color: palette.textDim, textAlign: 'center', lineHeight: 22 },
  proCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.primary, overflow: 'hidden' },
  proHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', padding: spacing.xl, borderBottomWidth: 1, borderBottomColor: alpha(palette.primary, 0.2) },
  proTitle: { fontSize: 20, fontWeight: '900', color: palette.text },
  proPeriod: { fontSize: 14, color: palette.textDim, marginLeft: spacing.xs },
  badge: { backgroundColor: palette.primary, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm },
  badgeText: { fontSize: 9, fontWeight: '800', color: palette.onPrimary },
  featuresList: { padding: spacing.xl, gap: spacing.md },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  featureText: { fontSize: 14, color: palette.text },
  noteCard: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start',
    marginTop: spacing.lg, padding: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  noteText: { flex: 1, color: palette.textDim, fontSize: 12, lineHeight: 18 },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function SubscriptionScreen() {
  return (
          <SubscriptionScreenContent />

  );
}
