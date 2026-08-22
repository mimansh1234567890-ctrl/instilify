import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { BarChart, Sparkline } from '@/components/Charts';
import { shareText } from '@/lib/actions';

const { width } = Dimensions.get('window');

import { FeatureGate } from '@/components/FeatureGate';

/**
 * Gated: every figure below is invented.
 *
 * Instilify connects to no social platform, so there is no source for a gender
 * split or a city breakdown. Shipping them would be handing a brand fabricated
 * evidence for a spending decision — `CreatorProfile.audienceData` exists in
 * the schema and nothing writes it.
 */
export default function AudienceScreen() {
  return (
    <FeatureGate feature="audienceDemographics">
      <FabricatedAudience />
    </FeatureGate>
  );
}

/** The old screen, kept only so the gate above has something to replace. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function FabricatedAudience() {
  const router = useRouter();
  const [platform, setPlatform] = useState<'all' | 'instagram' | 'youtube' | 'tiktok'>('all');

  const overview = [
    { label: 'Total Followers', value: '1.24M', change: '+12.4K this month', color: palette.primary, icon: 'people' },
    { label: 'Avg Engagement', value: '8.2%', change: '+0.4% vs last month', color: palette.mint, icon: 'heart' },
    { label: 'Weekly Reach', value: '3.8M', change: '+18% vs last week', color: palette.blue, icon: 'eye' },
    { label: 'Profile Visits', value: '45K', change: '+2.1K this week', color: palette.amber, icon: 'person' },
  ];

  const demographics = {
    gender: [
      { label: 'Female', pct: 62, color: palette.pink },
      { label: 'Male', pct: 35, color: palette.blue },
      { label: 'Other', pct: 3, color: palette.textDim },
    ],
    age: [
      { range: '13-17', pct: 8, color: palette.textDim },
      { range: '18-24', pct: 38, color: palette.primary },
      { range: '25-34', pct: 32, color: palette.blue },
      { range: '35-44', pct: 14, color: palette.mint },
      { range: '45+', pct: 8, color: palette.amber },
    ],
    topCities: [
      { city: 'Mumbai', pct: 22 },
      { city: 'Delhi', pct: 18 },
      { city: 'Bangalore', pct: 14 },
      { city: 'Hyderabad', pct: 10 },
      { city: 'Pune', pct: 8 },
      { city: 'Chennai', pct: 7 },
    ],
    topCountries: [
      { country: '🇮🇳 India', pct: 82 },
      { country: '🇺🇸 USA', pct: 8 },
      { country: '🇬🇧 UK', pct: 4 },
      { country: '🇦🇪 UAE', pct: 3 },
      { country: '🇨🇦 Canada', pct: 2 },
    ],
  };

  const growthData = [85, 92, 98, 105, 112, 118, 125, 132, 140, 148, 158, 168];
  const engagementData = [6.2, 7.1, 6.8, 7.5, 7.2, 8.0, 7.8, 8.2, 7.9, 8.4, 8.1, 8.5];

  const activeHours = [
    { hour: '6AM', activity: 15 }, { hour: '9AM', activity: 45 }, { hour: '12PM', activity: 72 },
    { hour: '3PM', activity: 55 }, { hour: '6PM', activity: 88 }, { hour: '9PM', activity: 95 },
    { hour: '12AM', activity: 32 },
  ];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Audience Insights</Text>
        <TouchableOpacity onPress={() => shareText('Check this out on Instilify')} style={s.backBtn}>
          <Ionicons name="share-outline" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Platform Filter */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          {[
            { key: 'all' as const, label: 'All Platforms', icon: 'globe-outline' },
            { key: 'instagram' as const, label: 'Instagram', icon: 'logo-instagram' },
            { key: 'youtube' as const, label: 'YouTube', icon: 'logo-youtube' },
            { key: 'tiktok' as const, label: 'TikTok', icon: 'logo-tiktok' },
          ].map(p => (
            <TouchableOpacity key={p.key} onPress={() => setPlatform(p.key)} style={[s.platformChip, platform === p.key && s.platformChipActive]}>
              <Ionicons name={p.icon as any} size={14} color={platform === p.key ? palette.primary : palette.textDim} />
              <Text style={[s.platformText, platform === p.key && s.platformTextActive]}>{p.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Overview Cards */}
        <View style={s.overviewGrid}>
          {overview.map((item, i) => (
            <View key={i} style={s.overviewCard}>
              <View style={[s.overviewIcon, { backgroundColor: alpha(item.color, 0.1) }]}>
                <Ionicons name={item.icon as any} size={16} color={item.color} />
              </View>
              <Text style={s.overviewLabel}>{item.label}</Text>
              <Text style={[s.overviewValue, { color: item.color }]}>{item.value}</Text>
              <Text style={s.overviewChange}>{item.change}</Text>
            </View>
          ))}
        </View>

        {/* Growth Chart */}
        <Text style={s.sectionTitle}>Follower Growth (12 months)</Text>
        <View style={s.chartCard}>
          <BarChart data={growthData} labels={['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']} color={palette.primary} height={100} showValues />
        </View>

        {/* Gender */}
        <Text style={s.sectionTitle}>Gender</Text>
        <View style={s.demoCard}>
          <View style={s.genderBar}>
            {demographics.gender.map((g, i) => (
              <View key={i} style={[s.genderSegment, { width: `${g.pct}%`, backgroundColor: g.color }]} />
            ))}
          </View>
          <View style={s.genderLabels}>
            {demographics.gender.map((g, i) => (
              <View key={i} style={s.genderLabel}>
                <View style={[s.genderDot, { backgroundColor: g.color }]} />
                <Text style={s.genderText}>{g.label} · {g.pct}%</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Age */}
        <Text style={s.sectionTitle}>Age Distribution</Text>
        <View style={s.demoCard}>
          {demographics.age.map((a, i) => (
            <View key={i} style={s.ageRow}>
              <Text style={s.ageRange}>{a.range}</Text>
              <View style={s.ageBarWrap}>
                <View style={[s.ageBarFill, { width: `${a.pct}%`, backgroundColor: a.color }]} />
              </View>
              <Text style={[s.agePct, { color: a.color }]}>{a.pct}%</Text>
            </View>
          ))}
        </View>

        {/* Cities */}
        <Text style={s.sectionTitle}>Top Cities</Text>
        <View style={s.demoCard}>
          {demographics.topCities.map((c, i) => (
            <View key={i} style={s.locationRow}>
              <Text style={s.locationRank}>#{i + 1}</Text>
              <Text style={s.locationName}>{c.city}</Text>
              <View style={s.locationBarWrap}>
                <View style={[s.locationBarFill, { width: `${(c.pct / 22) * 100}%` }]} />
              </View>
              <Text style={s.locationPct}>{c.pct}%</Text>
            </View>
          ))}
        </View>

        {/* Countries */}
        <Text style={s.sectionTitle}>Top Countries</Text>
        <View style={s.demoCard}>
          {demographics.topCountries.map((c, i) => (
            <View key={i} style={s.locationRow}>
              <Text style={s.locationRank}>#{i + 1}</Text>
              <Text style={s.locationName}>{c.country}</Text>
              <View style={s.locationBarWrap}>
                <View style={[s.locationBarFill, { width: `${(c.pct / 82) * 100}%` }]} />
              </View>
              <Text style={s.locationPct}>{c.pct}%</Text>
            </View>
          ))}
        </View>

        {/* Active Hours */}
        <Text style={s.sectionTitle}>Most Active Hours</Text>
        <View style={s.demoCard}>
          <View style={s.hoursRow}>
            {activeHours.map((h, i) => (
              <View key={i} style={s.hourCol}>
                <View style={s.hourBarWrap}>
                  <View style={[s.hourBarFill, { height: `${h.activity}%`, backgroundColor: h.activity > 70 ? palette.mint : palette.primary }]} />
                </View>
                <Text style={s.hourLabel}>{h.hour}</Text>
              </View>
            ))}
          </View>
          <Text style={s.hourHint}>Best posting time: 6PM — 9PM IST</Text>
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
  platformChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  platformChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  platformText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  platformTextActive: { color: palette.primary },
  overviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  overviewCard: { width: (width - spacing.lg * 2 - spacing.sm) / 2, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  overviewIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  overviewLabel: { fontSize: 10, color: palette.textDim, fontWeight: '600' },
  overviewValue: { fontSize: 22, fontWeight: '800', marginTop: 2 },
  overviewChange: { fontSize: 9, color: palette.mint, marginTop: 4, fontWeight: '600' },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  chartCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  demoCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  genderBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  genderSegment: { height: 12, borderRadius: 6 },
  genderLabels: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
  genderLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  genderDot: { width: 8, height: 8, borderRadius: 4 },
  genderText: { fontSize: 11, color: palette.textDim },
  ageRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  ageRange: { fontSize: 11, color: palette.textDim, width: 36 },
  ageBarWrap: { flex: 1, height: 8, backgroundColor: palette.surfaceHigh, borderRadius: 4, overflow: 'hidden' },
  ageBarFill: { height: 8, borderRadius: 4 },
  agePct: { fontSize: 12, fontWeight: '700', width: 32, textAlign: 'right' },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  locationRank: { fontSize: 10, color: palette.textGhost, width: 20 },
  locationName: { fontSize: 12, color: palette.text, fontWeight: '600', width: 80 },
  locationBarWrap: { flex: 1, height: 6, backgroundColor: palette.surfaceHigh, borderRadius: 3, overflow: 'hidden' },
  locationBarFill: { height: 6, borderRadius: 3, backgroundColor: palette.primary },
  locationPct: { fontSize: 11, color: palette.textDim, width: 32, textAlign: 'right' },
  hoursRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', height: 80, gap: 4 },
  hourCol: { flex: 1, alignItems: 'center' },
  hourBarWrap: { width: '100%', height: 60, backgroundColor: palette.surfaceHigh, borderRadius: 4, overflow: 'hidden', justifyContent: 'flex-end' },
  hourBarFill: { width: '100%', borderRadius: 4 },
  hourLabel: { fontSize: 8, color: palette.textGhost, marginTop: 4 },
  hourHint: { fontSize: 11, color: palette.mint, fontWeight: '600', textAlign: 'center', marginTop: spacing.md },
});
