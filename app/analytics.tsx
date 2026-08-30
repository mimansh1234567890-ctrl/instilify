import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { fromMinor, moneyShort as money } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';

type Period = '7 days' | '30 days' | '12 months';

const PERIODS: Period[] = ['7 days', '30 days', '12 months'];

/** Each period has its own series, labels and headline numbers. */
const seriesFor: Record<Period, { bars: number[]; labels: string[]; spend: string; roi: string; live: number }> = {
  '7 days': {
    bars: [40, 62, 55, 78, 70, 88, 95],
    labels: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
    spend: '₹14.8K',
    roi: '291%',
    live: 2,
  },
  '30 days': {
    bars: [35, 50, 42, 68, 55, 80, 72, 90, 65, 78, 95, 88],
    labels: ['1', '3', '6', '9', '12', '15', '18', '21', '24', '27', '29', '30'],
    spend: '₹86.2K',
    roi: '340%',
    live: 3,
  },
  '12 months': {
    bars: [30, 44, 38, 60, 52, 72, 66, 84, 58, 76, 92, 100],
    labels: ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'],
    spend: '₹7.42L',
    roi: '386%',
    live: 4,
  },
};

type Dashboard = {
  spend: number;
  earned: number;
  roi: number;
  activeCampaigns: number;
  totalCampaigns: number;
  totalCreators: number;
};



export default function AnalyticsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<Period>('30 days');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [bars, setBars] = useState<number[] | null>(null);

  // Live KPIs and revenue series; the seeded series stays as the fallback so
  // the chart still renders when the API is down.
  useEffect(() => {
    let cancelled = false;
    const months = period === '12 months' ? 12 : period === '30 days' ? 1 : 1;
    (async () => {
      try {
        const [d, rev] = await Promise.all([
          api.getDashboard() as Promise<Dashboard>,
          api.getMonthlyRevenue(months) as Promise<{ revenue?: number[] } | number[]>,
        ]);
        if (cancelled) return;
        setDash(d);
        const series = Array.isArray(rev) ? rev : rev?.revenue;
        if (series?.length) setBars(series);
      } catch {
        if (!cancelled) {
          setDash(null);
          setBars(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period]);

  const seeded = seriesFor[period];
  const data = {
    ...seeded,
    bars: bars ?? seeded.bars,
    labels: bars ? bars.map((_, i) => String(i + 1)) : seeded.labels,
    /* `spend` is `absMinor(...)` on the server — paise, like every amount on
       the wire. Passing it straight to money() printed it a hundred times too
       large: ₹1,800 of spend rendered as ₹1,80,000. */
    spend: dash ? money(fromMinor(Number(dash.spend))) : seeded.spend,
    roi: dash ? `${dash.roi}%` : seeded.roi,
  };
  const isLive = dash !== null;
  const peak = Math.max(...data.bars);

  return (
    <ScrollView
      style={s.container}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <PressableScale
          onPress={() => router.back()}
          style={s.backBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Analytics</ScreenTitle>
        {!isLive && (
          <View style={s.demoTag}><Text style={s.demoTagText}>DEMO</Text></View>
        )}
        {/* The period chip used to be a dead dropdown affordance. */}
        <PressableScale style={s.periodBtn} onPress={() => setPickerOpen((v) => !v)}>
          <Text style={s.periodText}>{period}</Text>
          <Ionicons name={pickerOpen ? 'chevron-up' : 'chevron-down'} size={14} color={palette.primary} />
        </PressableScale>
      </View>

      {!!pickerOpen && (
        <View style={s.periodMenu}>
          {PERIODS.map((p) => (
            <PressableScale
              key={p}
              style={s.periodItem}
              onPress={() => {
                setPeriod(p);
                setPickerOpen(false);
              }} accessibilityLabel="Apply this range">
              <Text style={[s.periodItemText, p === period && { color: palette.primarySoft, fontWeight: '700' }]}>{p}</Text>
              {p === period && <Ionicons name="checkmark" size={16} color={palette.primary} />}
            </PressableScale>
          ))}
        </View>
      )}

      {/* Key Metrics */}
      <View style={s.kpiRow}>
        {[
          { label: 'Total Spend', value: data.spend, color: palette.mint },
          { label: 'Total ROI', value: data.roi, color: palette.primary },
        ].map((k) => (
          <View key={k.label} style={s.kpiCard}>
            <Text style={s.kpiLabel}>{k.label}</Text>
            <Text style={s.kpiValue}>{k.value}</Text>
            <View style={[s.kpiBadge, { backgroundColor: alpha(k.color, 0.07) }]}>
              <Ionicons name="trending-up" size={12} color={k.color} />
              {/* A "+18%" delta beside a real figure was a literal. Instilify
                  keeps no prior-period comparison, so there is nothing to show. */}
            </View>
          </View>
        ))}
      </View>

      {/* Revenue Chart */}
      <View style={s.section}>
        <Text style={s.sectionTitle}>Revenue Trend</Text>
        <View style={s.chartCard}>
          <View style={s.chartBars}>
            {data.bars.map((h, i) => (
              <View key={`${period}-${i}`} style={s.barCol}>
                <LinearGradient
                  // Highlight the most recent buckets for the selected period.
                  colors={i >= data.bars.length - data.live ? gradients.primary : gradients.card}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={[s.bar, { height: Math.max(6, (h / peak) * 100) }]}
                />
                <Text style={s.barLabel}>{data.labels[i]}</Text>
              </View>
            ))}
          </View>
          <View style={s.chartLegend}>
            <View style={s.legendItem}>
              <View style={[s.legendDot, { backgroundColor: palette.primary }]} />
              <Text style={s.legendText}>Current</Text>
            </View>
            <View style={s.legendItem}>
              <View style={[s.legendDot, { backgroundColor: palette.surfaceRaised }]} />
              <Text style={s.legendText}>Previous</Text>
            </View>
          </View>
        </View>
      </View>

      {/*
        Three sections stood here and none of them had a source.
        
        "Engagement" reported 12.4M impressions, 842K clicks and 18.2K
        conversions; "Platform Mix" split spend across Instagram, TikTok,
        YouTube and Twitter; "Top Performers" named three creators with ROI
        percentages. All six were literals in this file. Instilify has no
        social integration, so it cannot see an impression or a click, and it
        does not compute per-creator ROI anywhere.
        
        They sat directly beneath two figures that *are* real — spend and ROI
        from `api.getDashboard()` — which is what made them convincing.
      */}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingBottom: 14,
  },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  demoTag: {
    backgroundColor: alpha(palette.amber, 0.14),
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: spacing.sm,
  },
  demoTagText: { color: palette.amber, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  periodBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: alpha(palette.primary, 0.1),
    borderRadius: 10,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  periodText: { color: palette.primary, fontSize: 12, fontWeight: '600' },

  periodMenu: {
    marginHorizontal: spacing.xl,
    marginBottom: 14,
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    overflow: 'hidden',
  },
  periodItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 13,
  },
  periodItemText: { color: palette.textMuted, fontSize: 14, fontWeight: '500' },

  kpiRow: { flexDirection: 'row', paddingHorizontal: spacing.xl, gap: 10, marginBottom: spacing.xxl },
  kpiCard: {
    flex: 1,
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
  },
  kpiLabel: { color: palette.textFaint, fontSize: 12, fontWeight: '600' },
  kpiValue: { color: palette.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginTop: spacing.xs },
  kpiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginTop: spacing.sm,
  },
  kpiChange: { fontSize: 12, fontWeight: '700' },

  section: { paddingHorizontal: spacing.xl, marginBottom: spacing.xxl },
  sectionTitle: { color: palette.text, fontSize: 17, fontWeight: '700', letterSpacing: -0.3, marginBottom: spacing.md },

  chartCard: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: palette.border,
  },
  chartBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 124, marginBottom: spacing.md },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 4 },
  barLabel: { color: palette.textGhost, fontSize: 9, fontWeight: '600', marginTop: 6 },
  chartLegend: { flexDirection: 'row', gap: spacing.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: palette.textFaint, fontSize: 11, fontWeight: '500' },

  engRow: { flexDirection: 'row', gap: 10 },
  engCard: {
    flex: 1,
    backgroundColor: palette.surface,
    borderRadius: 18,
    padding: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.border,
  },
  engValue: { color: palette.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  engLabel: { color: palette.textFaint, fontSize: 10, fontWeight: '600', marginTop: spacing.xs, textTransform: 'uppercase', letterSpacing: 0.5 },

  platformCard: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
  },
  platformBar: { flexDirection: 'row', height: 10, borderRadius: 6, overflow: 'hidden', marginBottom: spacing.lg, gap: 2 },
  platformSeg: { height: '100%' },
  platformRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: spacing.sm },
  platformName: { color: palette.textMuted, fontSize: 14, fontWeight: '500' },
  platformPct: { color: palette.text, fontSize: 15, fontWeight: '700' },

  topCard: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: palette.border,
  },
  topItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: spacing.lg,
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: palette.borderSoft,
  },
  topRank: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: alpha(palette.primary, 0.1),
    alignItems: 'center',
    justifyContent: 'center',
  },
  topRankText: { color: palette.primary, fontSize: 12, fontWeight: '800' },
  topName: { color: palette.text, fontSize: 15, fontWeight: '600' },
  topRoi: { fontSize: 14, fontWeight: '700' },
});
