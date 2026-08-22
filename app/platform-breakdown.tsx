import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

const PLATFORMS = [
  { name: 'Instagram', icon: 'logo-instagram', color: '#E4405F', followers: '1.2M', growth: '+12%', avgViews: '850K', engagement: '6.5%' },
  { name: 'YouTube', icon: 'logo-youtube', color: '#FF0000', followers: '890K', growth: '+8%', avgViews: '1.1M', engagement: '8.2%' },
  { name: 'TikTok', icon: 'logo-tiktok', color: '#fff', followers: '2.4M', growth: '+24%', avgViews: '3.2M', engagement: '9.4%' },
  { name: 'LinkedIn', icon: 'logo-linkedin', color: '#0A66C2', followers: '145K', growth: '+45%', avgViews: '85K', engagement: '4.1%' },
];

function PlatformBreakdownScreenContent() {
  const router = useRouter();
  const [loading, setLoading] = React.useState(true);
  const [data, setData] = React.useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getPlatformBreakdown();
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load breakdown', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const platforms = data?.platforms || PLATFORMS;
  const totalAudience = data?.totalAudience || '4.6M';
  const growth = data?.growth || '15% vs last month';

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Platform Breakdown</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Total Audience */}
        <View style={s.audienceCard}>
          <Text style={s.audienceLabel}>Total Audience</Text>
          <Text style={s.audienceValue}>{totalAudience}</Text>
          <View style={s.growthBadge}>
            <Ionicons name="arrow-up" size={12} color={palette.mint} />
            <Text style={s.growthText}>{growth}</Text>
          </View>
        </View>

        {/* Platform Share (Visual) */}
        <View style={s.shareRow}>
          {platforms.map((p: any, i: number) => {
            const flex = parseInt((p.followers || '').replace('M', '000').replace('K', '')) || 1;
            return <View key={i} style={[s.shareSegment, { backgroundColor: p.color || '#ccc', flex }]} />;
          })}
        </View>

        {/* Detailed Breakdown */}
        <Text style={s.sectionTitle}>Platform Metrics</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {platforms.map((p: any, i: number) => (
            <View key={i} style={s.platformCard}>
              <View style={s.platHeader}>
                <View style={[s.platIconWrap, { backgroundColor: alpha(p.color, 0.1) }]}>
                  <Ionicons name={p.icon as any} size={20} color={p.color} />
                </View>
                <Text style={s.platName}>{p.name}</Text>
                <View style={s.platGrowth}><Text style={s.platGrowthText}>{p.growth}</Text></View>
              </View>
              <View style={s.platStats}>
                <View style={s.platStatCol}>
                  <Text style={s.platStatValue}>{p.followers}</Text>
                  <Text style={s.platStatLabel}>Followers</Text>
                </View>
                <View style={s.platStatDivider} />
                <View style={s.platStatCol}>
                  <Text style={s.platStatValue}>{p.avgViews}</Text>
                  <Text style={s.platStatLabel}>Avg Views</Text>
                </View>
                <View style={s.platStatDivider} />
                <View style={s.platStatCol}>
                  <Text style={s.platStatValue}>{p.engagement}</Text>
                  <Text style={s.platStatLabel}>Engagement</Text>
                </View>
              </View>
            </View>
          ))}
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
  audienceCard: { alignItems: 'center', marginVertical: spacing.xl },
  audienceLabel: { fontSize: 12, color: palette.textDim, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 },
  audienceValue: { fontSize: 48, fontWeight: '900', color: palette.text },
  growthBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: alpha(palette.mint, 0.1), paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, marginTop: spacing.md },
  growthText: { fontSize: 12, fontWeight: '700', color: palette.mint },
  shareRow: { flexDirection: 'row', height: 12, marginHorizontal: spacing.lg, borderRadius: 6, overflow: 'hidden', marginBottom: spacing.xl },
  shareSegment: { height: '100%' },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  platformCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  platHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg },
  platIconWrap: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  platName: { flex: 1, fontSize: 16, fontWeight: '700', color: palette.text },
  platGrowth: { backgroundColor: alpha(palette.mint, 0.1), paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm },
  platGrowthText: { fontSize: 11, fontWeight: '700', color: palette.mint },
  platStats: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  platStatCol: { flex: 1, alignItems: 'center' },
  platStatDivider: { width: 1, height: 30, backgroundColor: palette.border },
  platStatValue: { fontSize: 16, fontWeight: '800', color: palette.text },
  platStatLabel: { fontSize: 10, color: palette.textGhost, marginTop: 4, textTransform: 'uppercase' },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */

export default function PlatformBreakdownScreen() {
  return (
    <FeatureGate feature="socialAnalytics">
      <PlatformBreakdownScreenContent />
    </FeatureGate>
  );
}
