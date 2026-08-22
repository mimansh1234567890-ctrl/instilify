import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { BarChart, Sparkline } from '@/components/Charts';
import { shareText } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

function CampaignAnalyticsScreenContent() {
  const router = useRouter();
  const { name } = useLocalSearchParams<{ name: string }>();
  const [period, setPeriod] = useState<'7d' | '30d' | '90d'>('30d');

  const kpis = [
    { label: 'Total Reach', value: '2.4M', change: '+18%', up: true, data: [20, 35, 28, 42, 38, 55, 48, 62, 58, 72], color: palette.primary },
    { label: 'Impressions', value: '5.8M', change: '+24%', up: true, data: [40, 55, 48, 65, 58, 78, 70, 85, 82, 95], color: palette.blue },
    { label: 'Engagement', value: '8.2%', change: '+2.1%', up: true, data: [5, 6, 5.5, 7, 6.8, 8, 7.5, 8.2, 7.8, 8.5], color: palette.mint },
    { label: 'Conversions', value: '12.4K', change: '+31%', up: true, data: [5, 8, 7, 12, 10, 15, 13, 18, 16, 20], color: palette.amber },
  ];

  const platformBreakdown = [
    { platform: 'Instagram', icon: 'logo-instagram', color: '#E4405F', reach: '1.2M', engagement: '9.1%', content: '12 posts' },
    { platform: 'YouTube', icon: 'logo-youtube', color: '#FF0000', reach: '890K', engagement: '6.8%', content: '3 videos' },
    { platform: 'TikTok', icon: 'logo-tiktok', color: '#fff', reach: '310K', engagement: '11.2%', content: '8 shorts' },
  ];

  const topContent = [
    { title: 'Summer Reel #2', views: '1.2M', likes: '95K', comments: '4.2K', shares: '12K', platform: 'Instagram' },
    { title: 'Product Review', views: '890K', likes: '45K', comments: '2.8K', shares: '8.5K', platform: 'YouTube' },
    { title: 'GRWM Challenge', views: '650K', likes: '78K', comments: '5.1K', shares: '15K', platform: 'TikTok' },
  ];

  const audienceDemo = {
    gender: [
      { label: 'Female', pct: 62, color: palette.pink },
      { label: 'Male', pct: 35, color: palette.blue },
      { label: 'Other', pct: 3, color: palette.textDim },
    ],
    ageGroups: [
      { label: '13-17', pct: 8 },
      { label: '18-24', pct: 38 },
      { label: '25-34', pct: 32 },
      { label: '35-44', pct: 14 },
      { label: '45+', pct: 8 },
    ],
  };

  const reachData = [15, 22, 18, 30, 25, 42, 38, 55, 48, 62, 58, 72];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Campaign Analytics</Text>
        <TouchableOpacity onPress={() => shareText('Check this out on Instilify')} style={s.backBtn}>
          <Ionicons name="share-outline" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Campaign Name */}
        <View style={s.campaignBanner}>
          <Text style={s.campaignName}>{name || 'Summer Fashion Campaign'}</Text>
          <View style={s.periodRow}>
            {(['7d', '30d', '90d'] as const).map(p => (
              <TouchableOpacity key={p} onPress={() => setPeriod(p)} style={[s.periodChip, period === p && s.periodChipActive]}>
                <Text style={[s.periodText, period === p && s.periodTextActive]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* KPIs */}
        <View style={s.kpiGrid}>
          {kpis.map((kpi, i) => (
            <View key={i} style={s.kpiCard}>
              <Text style={s.kpiLabel}>{kpi.label}</Text>
              <Text style={[s.kpiValue, { color: kpi.color }]}>{kpi.value}</Text>
              <View style={s.kpiChange}>
                <Ionicons name={kpi.up ? 'trending-up' : 'trending-down'} size={12} color={kpi.up ? palette.mint : palette.danger} />
                <Text style={[s.kpiChangeText, { color: kpi.up ? palette.mint : palette.danger }]}>{kpi.change}</Text>
              </View>
              <View style={{ marginTop: 8 }}>
                <Sparkline data={kpi.data} color={kpi.color} width={(width - spacing.lg * 2 - spacing.sm) / 2 - spacing.lg * 2} height={30} />
              </View>
            </View>
          ))}
        </View>

        {/* Reach Chart */}
        <Text style={s.sectionTitle}>Reach Over Time</Text>
        <View style={s.chartCard}>
          <BarChart data={reachData} labels={['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'W10', 'W11', 'W12']} color={palette.primary} height={120} showValues />
        </View>

        {/* Platform Breakdown */}
        <Text style={s.sectionTitle}>Platform Performance</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {platformBreakdown.map((p, i) => (
            <View key={i} style={s.platformCard}>
              <View style={[s.platformIcon, { backgroundColor: alpha(p.color, 0.12) }]}>
                <Ionicons name={p.icon as any} size={20} color={p.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.platformName}>{p.platform}</Text>
                <Text style={s.platformContent}>{p.content}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.platformReach}>{p.reach}</Text>
                <Text style={[s.platformEng, { color: palette.mint }]}>{p.engagement}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Top Content */}
        <Text style={s.sectionTitle}>Top Performing Content</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {topContent.map((content, i) => (
            <View key={i} style={s.contentCard}>
              <View style={s.contentRank}>
                <Text style={s.contentRankText}>#{i + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.contentTitle}>{content.title}</Text>
                <Text style={s.contentPlatform}>{content.platform}</Text>
              </View>
              <View style={s.contentMetrics}>
                <View style={s.contentMetric}>
                  <Ionicons name="eye-outline" size={10} color={palette.textDim} />
                  <Text style={s.contentMetricText}>{content.views}</Text>
                </View>
                <View style={s.contentMetric}>
                  <Ionicons name="heart-outline" size={10} color={palette.textDim} />
                  <Text style={s.contentMetricText}>{content.likes}</Text>
                </View>
                <View style={s.contentMetric}>
                  <Ionicons name="share-outline" size={10} color={palette.textDim} />
                  <Text style={s.contentMetricText}>{content.shares}</Text>
                </View>
              </View>
            </View>
          ))}
        </View>

        {/* Audience Demographics */}
        <Text style={s.sectionTitle}>Audience Reached</Text>
        <View style={s.demoCard}>
          <Text style={s.demoSubtitle}>Gender</Text>
          <View style={s.genderBar}>
            {audienceDemo.gender.map((g, i) => (
              <View key={i} style={[s.genderSegment, { width: `${g.pct}%`, backgroundColor: g.color }]} />
            ))}
          </View>
          <View style={s.genderLabels}>
            {audienceDemo.gender.map((g, i) => (
              <View key={i} style={s.genderLabel}>
                <View style={[s.genderDot, { backgroundColor: g.color }]} />
                <Text style={s.genderText}>{g.label} {g.pct}%</Text>
              </View>
            ))}
          </View>

          <Text style={[s.demoSubtitle, { marginTop: spacing.xl }]}>Age Groups</Text>
          <View style={s.ageRow}>
            {audienceDemo.ageGroups.map((age, i) => (
              <View key={i} style={s.ageCol}>
                <View style={s.ageBarWrap}>
                  <View style={[s.ageBarFill, { height: `${age.pct * 2}%` }]} />
                </View>
                <Text style={s.ageLabel}>{age.label}</Text>
                <Text style={s.agePct}>{age.pct}%</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ROI */}
        <Text style={s.sectionTitle}>Return on Investment</Text>
        <View style={s.roiCard}>
          <View style={s.roiRow}>
            <Text style={s.roiLabel}>Campaign Spend</Text>
            <Text style={s.roiValue}>₹2,50,000</Text>
          </View>
          <View style={s.roiRow}>
            <Text style={s.roiLabel}>Estimated Revenue</Text>
            <Text style={[s.roiValue, { color: palette.mint }]}>₹8,50,000</Text>
          </View>
          <View style={[s.roiRow, { borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing.md }]}>
            <Text style={[s.roiLabel, { fontWeight: '700', color: palette.text }]}>ROI</Text>
            <Text style={[s.roiValue, { color: palette.mint, fontSize: 22 }]}>340%</Text>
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
  campaignBanner: { paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  campaignName: { fontSize: 18, fontWeight: '800', color: palette.text },
  periodRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  periodChip: { paddingHorizontal: 16, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  periodChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  periodText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  periodTextActive: { color: palette.primary },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  kpiCard: { width: (width - spacing.lg * 2 - spacing.sm) / 2, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  kpiLabel: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  kpiValue: { fontSize: 22, fontWeight: '800', marginTop: 4 },
  kpiChange: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  kpiChangeText: { fontSize: 11, fontWeight: '600' },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  chartCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  platformCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  platformIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  platformName: { fontSize: 14, fontWeight: '700', color: palette.text },
  platformContent: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  platformReach: { fontSize: 14, fontWeight: '700', color: palette.text },
  platformEng: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  contentCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  contentRank: { width: 28, height: 28, borderRadius: 14, backgroundColor: alpha(palette.amber, 0.12), alignItems: 'center', justifyContent: 'center' },
  contentRankText: { fontSize: 12, fontWeight: '800', color: palette.amber },
  contentTitle: { fontSize: 13, fontWeight: '700', color: palette.text },
  contentPlatform: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  contentMetrics: { gap: 4 },
  contentMetric: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  contentMetricText: { fontSize: 10, color: palette.textDim },
  demoCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  demoSubtitle: { fontSize: 12, fontWeight: '700', color: palette.text, marginBottom: spacing.md },
  genderBar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden' },
  genderSegment: { height: 10 },
  genderLabels: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
  genderLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  genderDot: { width: 8, height: 8, borderRadius: 4 },
  genderText: { fontSize: 11, color: palette.textDim },
  ageRow: { flexDirection: 'row', justifyContent: 'space-between' },
  ageCol: { alignItems: 'center' },
  ageBarWrap: { width: 20, height: 60, backgroundColor: palette.surfaceHigh, borderRadius: 4, overflow: 'hidden', justifyContent: 'flex-end' },
  ageBarFill: { width: 20, backgroundColor: palette.primary, borderRadius: 4 },
  ageLabel: { fontSize: 9, color: palette.textDim, marginTop: 4 },
  agePct: { fontSize: 10, fontWeight: '700', color: palette.text },
  roiCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border, gap: spacing.sm },
  roiRow: { flexDirection: 'row', justifyContent: 'space-between' },
  roiLabel: { fontSize: 13, color: palette.textDim },
  roiValue: { fontSize: 14, fontWeight: '700', color: palette.text },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */

export default function CampaignAnalyticsScreen() {
  return (
    <FeatureGate feature="campaignAnalytics">
      <CampaignAnalyticsScreenContent />
    </FeatureGate>
  );
}
