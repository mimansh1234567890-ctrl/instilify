import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { alpha, gradients, palette } from '@/constants/theme';
import { api } from '@/lib/api';

type Period = '7 days' | '30 days' | '12 months';

const PERIODS: Period[] = ['7 days', '30 days', '12 months'];

/** Each period has its own series, labels and headline numbers. */
const seriesFor: Record<Period, { bars: number[]; labels: string[]; spend: string; roi: string; live: number }> = {
  '7 days': {
    bars: [40, 62, 55, 78, 70, 88, 95],
    labels: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
    spend: '$14.8K',
    roi: '291%',
    live: 2,
  },
  '30 days': {
    bars: [35, 50, 42, 68, 55, 80, 72, 90, 65, 78, 95, 88],
    labels: ['1', '3', '6', '9', '12', '15', '18', '21', '24', '27', '29', '30'],
    spend: '$86.2K',
    roi: '340%',
    live: 3,
  },
  '12 months': {
    bars: [30, 44, 38, 60, 52, 72, 66, 84, 58, 76, 92, 100],
    labels: ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'],
    spend: '$742K',
    roi: '386%',
    live: 4,
  },
};

const platforms = [
  { name: 'Instagram', pct: 45, color: palette.pink, icon: 'logo-instagram' as const },
  { name: 'TikTok', pct: 30, color: palette.text, icon: 'musical-notes' as const },
  { name: 'YouTube', pct: 18, color: palette.danger, icon: 'logo-youtube' as const },
  { name: 'Twitter', pct: 7, color: palette.blue, icon: 'logo-twitter' as const },
];

const topCreators = [
  { name: 'Sarah C.', roi: '420%', color: palette.mint },
  { name: 'Alex R.', roi: '380%', color: palette.primary },
  { name: 'Priya S.', roi: '310%', color: palette.pink },
];

type Dashboard = {
  spend: number;
  earned: number;
  roi: number;
  activeCampaigns: number;
  totalCampaigns: number;
  totalCreators: number;
};

/** 86200 -> "$86.2K", 742000 -> "$742K" */
function money(n: number): string {
  if (n >= 1_000_000) return '$' + (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1_000) return '$' + (n / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  return '$' + Math.round(n);
}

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
    spend: dash ? money(dash.spend) : seeded.spend,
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
        <TouchableOpacity
          onPress={() => router.back()}
          style={s.backBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Analytics</Text>
        {!isLive && (
          <View style={s.demoTag}><Text style={s.demoTagText}>DEMO</Text></View>
        )}
        {/* The period chip used to be a dead dropdown affordance. */}
        <TouchableOpacity style={s.periodBtn} onPress={() => setPickerOpen((v) => !v)} activeOpacity={0.7}>
          <Text style={s.periodText}>{period}</Text>
          <Ionicons name={pickerOpen ? 'chevron-up' : 'chevron-down'} size={14} color={palette.primary} />
        </TouchableOpacity>
      </View>

      {pickerOpen && (
        <View style={s.periodMenu}>
          {PERIODS.map((p) => (
            <TouchableOpacity
              key={p}
              style={s.periodItem}
              onPress={() => {
                setPeriod(p);
                setPickerOpen(false);
              }}>
              <Text style={[s.periodItemText, p === period && { color: palette.primarySoft, fontWeight: '700' }]}>{p}</Text>
              {p === period && <Ionicons name="checkmark" size={16} color={palette.primary} />}
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Key Metrics */}
      <View style={s.kpiRow}>
        {[
          { label: 'Total Spend', value: data.spend, change: '+18%', color: palette.mint },
          { label: 'Total ROI', value: data.roi, change: '+52%', color: palette.primary },
        ].map((k) => (
          <View key={k.label} style={s.kpiCard}>
            <Text style={s.kpiLabel}>{k.label}</Text>
            <Text style={s.kpiValue}>{k.value}</Text>
            <View style={[s.kpiBadge, { backgroundColor: alpha(k.color, 0.07) }]}>
              <Ionicons name="trending-up" size={12} color={k.color} />
              <Text style={[s.kpiChange, { color: k.color }]}>{k.change}</Text>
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
                  colors={i >= data.bars.length - data.live ? gradients.primary : (['#1e1e42', '#252550'] as const)}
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
              <View style={[s.legendDot, { backgroundColor: '#252550' }]} />
              <Text style={s.legendText}>Previous</Text>
            </View>
          </View>
        </View>
      </View>

      {/* Engagement Stats */}
      <View style={s.section}>
        <Text style={s.sectionTitle}>Engagement</Text>
        <View style={s.engRow}>
          {[
            { label: 'Impressions', value: '12.4M', icon: 'eye-outline' as const, color: palette.primary },
            { label: 'Clicks', value: '842K', icon: 'hand-left-outline' as const, color: palette.mint },
            { label: 'Conversions', value: '18.2K', icon: 'cart-outline' as const, color: palette.amber },
          ].map((e) => (
            <View key={e.label} style={s.engCard}>
              <Ionicons name={e.icon} size={20} color={e.color} style={{ marginBottom: 8 }} />
              <Text style={s.engValue}>{e.value}</Text>
              <Text style={s.engLabel}>{e.label}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Platform Breakdown */}
      <View style={s.section}>
        <Text style={s.sectionTitle}>Platform Mix</Text>
        <View style={s.platformCard}>
          <View style={s.platformBar}>
            {platforms.map((p, i) => (
              <View
                key={p.name}
                style={[
                  s.platformSeg,
                  {
                    flex: p.pct,
                    backgroundColor: p.color,
                    borderTopLeftRadius: i === 0 ? 6 : 0,
                    borderBottomLeftRadius: i === 0 ? 6 : 0,
                    borderTopRightRadius: i === platforms.length - 1 ? 6 : 0,
                    borderBottomRightRadius: i === platforms.length - 1 ? 6 : 0,
                  },
                ]}
              />
            ))}
          </View>
          {platforms.map((p) => (
            <View key={p.name} style={s.platformRow}>
              <Ionicons name={p.icon} size={18} color={p.color} />
              <Text style={s.platformName}>{p.name}</Text>
              <View style={{ flex: 1 }} />
              <Text style={s.platformPct}>{p.pct}%</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Top Performers */}
      <View style={s.section}>
        <Text style={s.sectionTitle}>Top Performers</Text>
        <View style={s.topCard}>
          {topCreators.map((c, i) => (
            <View key={c.name} style={[s.topItem, i === topCreators.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={s.topRank}>
                <Text style={s.topRankText}>#{i + 1}</Text>
              </View>
              <Text style={s.topName}>{c.name}</Text>
              <View style={{ flex: 1 }} />
              <Text style={[s.topRoi, { color: c.color }]}>{c.roi} ROI</Text>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  backBtn: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  demoTag: {
    backgroundColor: alpha(palette.amber, 0.14),
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 8,
  },
  demoTagText: { color: palette.amber, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  periodBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: alpha(palette.primary, 0.1),
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  periodText: { color: palette.primary, fontSize: 12, fontWeight: '600' },

  periodMenu: {
    marginHorizontal: 20,
    marginBottom: 14,
    backgroundColor: palette.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    overflow: 'hidden',
  },
  periodItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  periodItemText: { color: palette.textMuted, fontSize: 14, fontWeight: '500' },

  kpiRow: { flexDirection: 'row', paddingHorizontal: 20, gap: 10, marginBottom: 24 },
  kpiCard: {
    flex: 1,
    backgroundColor: palette.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
  },
  kpiLabel: { color: palette.textFaint, fontSize: 12, fontWeight: '600' },
  kpiValue: { color: palette.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginTop: 4 },
  kpiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: 8,
  },
  kpiChange: { fontSize: 12, fontWeight: '700' },

  section: { paddingHorizontal: 20, marginBottom: 24 },
  sectionTitle: { color: palette.text, fontSize: 17, fontWeight: '700', letterSpacing: -0.3, marginBottom: 12 },

  chartCard: {
    backgroundColor: palette.surface,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: palette.border,
  },
  chartBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 124, marginBottom: 12 },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 4 },
  barLabel: { color: palette.textGhost, fontSize: 9, fontWeight: '600', marginTop: 6 },
  chartLegend: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: palette.textFaint, fontSize: 11, fontWeight: '500' },

  engRow: { flexDirection: 'row', gap: 10 },
  engCard: {
    flex: 1,
    backgroundColor: palette.surface,
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.border,
  },
  engValue: { color: palette.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  engLabel: { color: palette.textFaint, fontSize: 10, fontWeight: '600', marginTop: 4, textTransform: 'uppercase', letterSpacing: 0.5 },

  platformCard: {
    backgroundColor: palette.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
  },
  platformBar: { flexDirection: 'row', height: 10, borderRadius: 6, overflow: 'hidden', marginBottom: 16, gap: 2 },
  platformSeg: { height: '100%' },
  platformRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  platformName: { color: palette.textMuted, fontSize: 14, fontWeight: '500' },
  platformPct: { color: palette.text, fontSize: 15, fontWeight: '700' },

  topCard: {
    backgroundColor: palette.surface,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: palette.border,
  },
  topItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 12,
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
