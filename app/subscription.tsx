import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { FeatureGate } from '@/components/FeatureGate';

function SubscriptionScreenContent() {
  const router = useRouter();
  const [loading, setLoading] = React.useState(true);
  const [data, setData] = React.useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getSubscriptionStatus();
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load subscription', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const currentPlan = data?.currentPlan || 'Basic (Free)';
  const feeLabel = data?.feeLabel || '10% Platform Fee on Deals';
  const proFeatures = data?.proFeatures || [
    '0% Platform Fees on all deals',
    'Unlimited AI Caption & Contract Generation',
    'Advanced Audience Demographics',
    'Competitor Analysis & Benchmarking',
    'Priority placement in Brand Search',
    'Custom domain for your Bio Link'
  ];

  const handleUpgrade = async () => {
    try {
      setLoading(true);
      await api.upgradeSubscription('pro_monthly');
      Toast.show({ type: 'success', text1: 'Upgraded successfully' });
      // Reload status
      const res = await api.getSubscriptionStatus();
      setData(res);
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Upgrade failed', text2: e.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="close" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Upgrade</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        <View style={s.hero}>
          <Text style={s.heroTitle}>Unlock Your Full Potential</Text>
          <Text style={s.heroDesc}>Get advanced AI tools, zero platform fees, and priority brand matchmaking.</Text>
        </View>

        {/* Current Plan */}
        <View style={s.currentPlan}>
          <Text style={s.currentText}>Current Plan: <Text style={{ fontWeight: '800', color: palette.text }}>{currentPlan}</Text></Text>
          <Text style={s.currentFee}>{feeLabel}</Text>
        </View>

        {/* Pro Plan Card */}
        <View style={s.proCard}>
          <LinearGradient colors={[alpha(palette.primary, 0.15), alpha(palette.bg, 0)]} style={StyleSheet.absoluteFill} />
          
          <View style={s.proHeader}>
            <View>
              <Text style={s.proTitle}>Instilify PRO</Text>
              <View style={s.proPriceRow}>
                <Text style={s.proPrice}>₹1,999</Text>
                <Text style={s.proPeriod}>/month</Text>
              </View>
            </View>
            <View style={s.badge}><Text style={s.badgeText}>RECOMMENDED</Text></View>
          </View>

          <View style={s.featuresList}>
            {proFeatures.map((f: string, i: number) => (
              <View key={i} style={s.featureRow}>
                <Ionicons name="checkmark-circle" size={18} color={palette.mint} />
                <Text style={s.featureText}>{f}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity onPress={handleUpgrade} style={s.upgradeBtn} disabled={loading}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.upgradeBtnGrad}>
              <Text style={s.upgradeBtnText}>{loading ? 'Upgrading...' : 'Upgrade to PRO'}</Text>
            </LinearGradient>
          </TouchableOpacity>
          <Text style={s.guarantee}>Cancel anytime. No hidden fees.</Text>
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
  currentPlan: { marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  currentText: { fontSize: 14, color: palette.textDim },
  currentFee: { fontSize: 12, color: palette.danger, marginTop: 4, fontWeight: '600' },
  proCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.primary, overflow: 'hidden' },
  proHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', padding: spacing.xl, borderBottomWidth: 1, borderBottomColor: alpha(palette.primary, 0.2) },
  proTitle: { fontSize: 20, fontWeight: '900', color: palette.text },
  proPriceRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8 },
  proPrice: { fontSize: 32, fontWeight: '900', color: palette.primary },
  proPeriod: { fontSize: 14, color: palette.textDim, marginLeft: 4 },
  badge: { backgroundColor: palette.primary, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm },
  badgeText: { fontSize: 9, fontWeight: '800', color: '#fff' },
  featuresList: { padding: spacing.xl, gap: spacing.md },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  featureText: { fontSize: 14, color: palette.text },
  upgradeBtn: { marginHorizontal: spacing.xl, borderRadius: radius.lg, overflow: 'hidden' },
  upgradeBtnGrad: { paddingVertical: 16, alignItems: 'center' },
  upgradeBtnText: { fontSize: 16, fontWeight: '800', color: '#fff' },
  guarantee: { textAlign: 'center', fontSize: 11, color: palette.textDim, marginVertical: spacing.lg },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function SubscriptionScreen() {
  return (
    <FeatureGate feature="subscriptions">
      <SubscriptionScreenContent />
    </FeatureGate>
  );
}
