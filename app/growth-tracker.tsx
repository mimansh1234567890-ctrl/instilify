import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { shareText } from '@/lib/actions';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

const MILESTONES = [
  { value: '1M', date: 'Aug 2026', achieved: true },
  { value: '1.25M', date: 'Oct 2026', achieved: false, current: true },
  { value: '1.5M', date: 'Dec 2026', achieved: false },
  { value: '2M', date: 'Mar 2027', achieved: false },
];

function GrowthTrackerScreenContent() {
  const router = useRouter();
  const [loading, setLoading] = React.useState(true);
  const [data, setData] = React.useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getGrowthTrackerData();
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load growth data', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const milestones = data?.milestones || MILESTONES;
  const netNew = data?.netNewFollowers || '+420K';
  const targetLabel = data?.nextMilestone?.targetLabel || '1.25M Followers';
  const targetValue = data?.nextMilestone?.targetValue || '1.24M / 1.25M';
  const targetProgress = data?.nextMilestone?.progressPct || '95%';
  const targetSubtext = data?.nextMilestone?.subtext || '~10,000 away. Estimated to hit by next week!';

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Growth Tracker</Text>
        <TouchableOpacity onPress={() => shareText('Check this out on Instilify')} style={s.backBtn}><Ionicons name="share-social-outline" size={20} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Growth Chart Placeholder */}
        <View style={s.chartCard}>
          <View style={s.chartHeader}>
            <Text style={s.chartTitle}>Follower Growth</Text>
            <View style={s.chartPeriod}><Text style={s.chartPeriodText}>1Y</Text></View>
          </View>
          {/* Simulated Chart */}
          <View style={s.chartArea}>
            <View style={s.chartLine} />
            <View style={s.chartGradient} />
            <View style={s.chartPoint} />
          </View>
          <View style={s.chartFooter}>
            <Text style={s.chartStat}>{netNew}</Text>
            <Text style={s.chartStatLabel}>Net New Followers (12 mo)</Text>
          </View>
        </View>

        {/* Next Milestone */}
        <Text style={s.sectionTitle}>Milestones</Text>
        <View style={s.milestoneCard}>
          <Text style={s.msLabel}>Target: {targetLabel}</Text>
          <Text style={s.msValue}>{targetValue}</Text>
          <View style={s.msBarBg}>
            <View style={[s.msBarFill, { width: targetProgress }]} />
          </View>
          <Text style={s.msSubText}>{targetSubtext}</Text>
        </View>

        {/* Milestone Path */}
        <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xl }}>
          {milestones.map((m: any, i: number) => (
            <View key={i} style={s.pathRow}>
              <View style={s.pathTimeline}>
                <View style={[s.pathDot, m.achieved ? s.pathDotAchieved : (m.current ? s.pathDotCurrent : {})]} />
                {i < milestones.length - 1 && <View style={[s.pathLine, m.achieved ? s.pathLineAchieved : {}]} />}
              </View>
              <View style={[s.pathContent, !m.achieved && !m.current && { opacity: 0.5 }]}>
                <Text style={s.pathValue}>{m.value} Followers</Text>
                <Text style={s.pathDate}>{m.achieved ? `Achieved ${m.date}` : `Target: ${m.date}`}</Text>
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
  chartCard: { margin: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  chartHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.xl },
  chartTitle: { fontSize: 16, fontWeight: '700', color: palette.text },
  chartPeriod: { backgroundColor: palette.surfaceHigh, paddingHorizontal: 12, paddingVertical: 4, borderRadius: radius.pill },
  chartPeriodText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  chartArea: { height: 150, justifyContent: 'center', alignItems: 'center', position: 'relative' },
  chartLine: { position: 'absolute', width: '100%', height: 2, backgroundColor: palette.primary, transform: [{ rotate: '-15deg' }] },
  chartGradient: { position: 'absolute', width: '100%', height: '100%', backgroundColor: alpha(palette.primary, 0.1), top: '40%' },
  chartPoint: { position: 'absolute', right: 20, top: 40, width: 12, height: 12, borderRadius: 6, backgroundColor: palette.primary, borderWidth: 2, borderColor: palette.bg },
  chartFooter: { marginTop: spacing.xl, borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing.md, alignItems: 'center' },
  chartStat: { fontSize: 24, fontWeight: '800', color: palette.mint },
  chartStatLabel: { fontSize: 11, color: palette.textDim, marginTop: 4 },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  milestoneCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: alpha(palette.primary, 0.3) },
  msLabel: { fontSize: 12, color: palette.textDim, fontWeight: '600' },
  msValue: { fontSize: 24, fontWeight: '800', color: palette.text, marginVertical: spacing.sm },
  msBarBg: { height: 8, backgroundColor: palette.surfaceHigh, borderRadius: 4, overflow: 'hidden', marginBottom: spacing.sm },
  msBarFill: { height: '100%', backgroundColor: palette.primary, borderRadius: 4 },
  msSubText: { fontSize: 11, color: palette.primary },
  pathRow: { flexDirection: 'row', gap: spacing.md, minHeight: 60 },
  pathTimeline: { alignItems: 'center', width: 16 },
  pathDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: palette.surfaceHigh, borderWidth: 2, borderColor: palette.border, marginTop: 4 },
  pathDotAchieved: { backgroundColor: palette.mint, borderColor: palette.mint },
  pathDotCurrent: { borderColor: palette.primary, backgroundColor: palette.bg },
  pathLine: { width: 2, flex: 1, backgroundColor: palette.border, marginTop: 4 },
  pathLineAchieved: { backgroundColor: palette.mint },
  pathContent: { flex: 1, paddingBottom: spacing.lg },
  pathValue: { fontSize: 16, fontWeight: '700', color: palette.text },
  pathDate: { fontSize: 12, color: palette.textDim, marginTop: 4 },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */

export default function GrowthTrackerScreen() {
  return (
    <FeatureGate feature="growthTracker">
      <GrowthTrackerScreenContent />
    </FeatureGate>
  );
}
