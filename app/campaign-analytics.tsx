import React, { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { EmptyState } from '@/components/EmptyState';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

type CampaignStats = {
  campaignId: string;
  title: string;
  reach: number;
  impressions: number;
  engagementRate: number;
  conversions: number;
  spend: string;
  roi: number | null;
  platforms: { platform: string; reach: number; engagement: number }[];
  topContent: { title: string; views: number; likes: number }[];
};

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

const PLATFORM_ICONS: Record<string, { icon: string; color: string }> = {
  INSTAGRAM: { icon: 'logo-instagram', color: '#E4405F' },
  YOUTUBE: { icon: 'logo-youtube', color: '#FF0000' },
  TIKTOK: { icon: 'musical-notes', color: '#69C9D0' },
  TWITTER: { icon: 'logo-twitter', color: '#1DA1F2' },
};

function CampaignAnalyticsScreenContent() {
  const router = useRouter();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [stats, setStats] = useState<CampaignStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!id) { setError('No campaign selected'); setLoading(false); return; }
      let cancelled = false;
      setLoading(true);
      api.getCampaignAnalytics(id)
        .then((data: CampaignStats) => { if (!cancelled) setStats(data); })
        .catch((err: any) => { if (!cancelled) setError(err.message); })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }, [id]),
  );

  const kpis = stats ? [
    { label: 'Total Reach', value: fmt(stats.reach), color: palette.primary, icon: 'eye-outline' },
    { label: 'Impressions', value: fmt(stats.impressions), color: palette.blue, icon: 'layers-outline' },
    { label: 'Engagement', value: `${stats.engagementRate.toFixed(1)}%`, color: palette.mint, icon: 'heart-outline' },
    { label: 'Conversions', value: fmt(stats.conversions), color: palette.amber, icon: 'cart-outline' },
  ] : [];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <View style={{ flex: 1, marginHorizontal: spacing.md }}>
          <ScreenTitle style={s.headerTitle} numberOfLines={1}>
            {name ?? stats?.title ?? 'Campaign Analytics'}
          </ScreenTitle>
        </View>
        <View style={s.backBtn} />
      </View>

      {loading ? (
        <Loading size="large" color={palette.primary} style={{ marginTop: 60 }} />
      ) : error ? (
        <View style={{ alignItems: 'center', padding: 40 }}>
          <Ionicons name="alert-circle-outline" size={40} color={palette.danger} />
          <Text style={{ color: palette.textDim, marginTop: spacing.md, textAlign: 'center' }}>{error}</Text>
        </View>
      ) : !stats ? (
        <EmptyState icon="analytics-outline" title="No data" subtitle="Analytics will appear once the campaign has activity" />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          {/* KPI Grid */}
          <View style={s.kpiGrid}>
            {kpis.map(k => (
              <View key={k.label} style={s.kpiCard}>
                <View style={[s.kpiIcon, { backgroundColor: alpha(k.color, 0.1) }]}>
                  <Ionicons name={k.icon as any} size={18} color={k.color} />
                </View>
                <Text style={[s.kpiValue, { color: k.color }]}>{k.value}</Text>
                <Text style={s.kpiLabel}>{k.label}</Text>
              </View>
            ))}
          </View>

          {/* Spend & ROI */}
          <View style={s.spendCard}>
            <View style={{ flex: 1 }}>
              <Text style={s.spendLabel}>Total Spend</Text>
              <Text style={s.spendValue}>{stats.spend}</Text>
            </View>
            {stats.roi != null && (
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.spendLabel}>ROI</Text>
                <Text style={[s.spendValue, { color: stats.roi > 0 ? palette.mint : palette.danger }]}>
                  {stats.roi > 0 ? '+' : ''}{stats.roi.toFixed(1)}x
                </Text>
              </View>
            )}
          </View>

          {/* Platform Breakdown */}
          {!!stats.platforms && stats.platforms.length > 0 && (
            <>
              <Text style={s.sectionTitle}>Platform Breakdown</Text>
              <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
                {stats.platforms.map(p => {
                  const meta = PLATFORM_ICONS[p.platform] ?? { icon: 'globe-outline', color: palette.textDim };
                  return (
                    <View key={p.platform} style={s.platformRow}>
                      <View style={[s.platformIcon, { backgroundColor: alpha(meta.color, 0.1) }]}>
                        <Ionicons name={meta.icon as any} size={20} color={meta.color} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.platformName}>{p.platform}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.platformStat}>{fmt(p.reach)} reach</Text>
                        <Text style={s.platformEr}>{p.engagement.toFixed(1)}% ER</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </>
          )}

          {/* Top Content */}
          {!!stats.topContent && stats.topContent.length > 0 && (
            <>
              <Text style={s.sectionTitle}>Top Content</Text>
              <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
                {stats.topContent.map((c, i) => (
                  <View key={i} style={s.contentRow}>
                    <View style={s.contentRank}>
                      <Text style={s.contentRankText}>#{i + 1}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.contentTitle} numberOfLines={1}>{c.title}</Text>
                      <Text style={s.contentMeta}>{fmt(c.views)} views · {fmt(c.likes)} likes</Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.lg },
  kpiCard: { width: '47%', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  kpiIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  kpiValue: { fontSize: 22, fontWeight: '800' },
  kpiLabel: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  spendCard: { flexDirection: 'row', marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.lg },
  spendLabel: { fontSize: 11, color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.5 },
  spendValue: { fontSize: 20, fontWeight: '800', color: palette.text, marginTop: 2 },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.md },
  platformRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  platformIcon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  platformName: { fontSize: 13, fontWeight: '600', color: palette.text },
  platformStat: { fontSize: 13, fontWeight: '700', color: palette.mint },
  platformEr: { fontSize: 11, color: palette.textDim },
  contentRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  contentRank: { width: 28, height: 28, borderRadius: 14, backgroundColor: alpha(palette.primary, 0.1), alignItems: 'center', justifyContent: 'center' },
  contentRankText: { fontSize: 11, fontWeight: '800', color: palette.primary },
  contentTitle: { fontSize: 13, fontWeight: '600', color: palette.text },
  contentMeta: { fontSize: 11, color: palette.textDim, marginTop: 2 },
});

export default function CampaignAnalyticsScreen() {
  return <CampaignAnalyticsScreenContent />;
}
