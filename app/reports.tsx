import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { BarChart, Sparkline, StatCard } from '@/components/Charts';
import { api } from '@/lib/api';
import { fromMinor, money } from '@/lib/money';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

function ReportsScreenContent() {
  const router = useRouter();
  /**
   * Months, not "week / month / quarter / year".
   *
   * The chips said those four and were wired to nothing — changing them
   * refetched no data and moved no number, because the only thing this screen
   * fetched was `GET /reports`, a stub returning `{ reports: [] }`. The
   * revenue endpoint answers in whole months, so these are the periods it can
   * actually honour. A control that cannot change the answer should not be on
   * screen.
   */
  const [months, setMonths] = useState(6);
  const [summary, setSummary] = useState<any>(null);
  const [revenue, setRevenue] = useState<{ month: string; amount: string | number }[]>([]);
  const [loading, setLoading] = useState(true);

  /**
   * `/analytics/dashboard` and `/analytics/revenue`, which are computed from
   * transactions — rather than `/reports`, which returned `{ reports: [] }`
   * and always had.
   *
   * Every figure on this screen fell back to a hardcoded literal when that
   * arrived empty: "₹0" revenue, "0" campaigns, "0%" ROI, each under a green
   * upward arrow because `changePositive` was hardcoded true. The PDF export
   * carried the same zeros out of the building under the title "Instilify CRM
   * & Revenue Report".
   */
  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const [dash, rev] = await Promise.all([
            api.getDashboard() as Promise<any>,
            api.getMonthlyRevenue(months) as Promise<any>,
          ]);
          setSummary(dash);
          setRevenue(Array.isArray(rev) ? rev : []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load reports', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [months])
  );

  /**
   * The figures, derived once from what the server actually sends.
   *
   * Money arrives as paise; ROI arrives already rounded to whole percent. No
   * `change` and no sparkline: nothing records a previous period, so a delta
   * would be invented — the same reason the agency dashboard carries none.
   */
  const earned = summary ? Number(summary.earned ?? 0) : null;
  const spend = summary ? Number(summary.spend ?? 0) : null;
  const figures = {
    revenue: earned === null ? '—' : money(fromMinor(earned)),
    spend: spend === null ? '—' : money(fromMinor(spend)),
    campaigns: summary ? String(summary.totalCampaigns ?? 0) : '—',
    live: summary ? String(summary.activeCampaigns ?? 0) : '—',
    roi: summary?.roi == null ? '—' : `${summary.roi}%`,
    creators: summary ? String(summary.totalCreators ?? 0) : '—',
  };

  /** Whole months, newest last, as the chart wants them. */
  const chart = {
    data: revenue.map((r) => fromMinor(Number(r.amount ?? 0))),
    labels: revenue.map((r) => String(r.month).slice(5)),
  };

  const exportReport = async () => {
    try {
      const html = `
        <html>
          <head>
            <style>
              body { font-family: -apple-system, sans-serif; padding: 40px; color: #111; }
              h1 { font-size: 24px; margin-bottom: 20px; }
              .card { background: #f9f9f9; padding: 20px; border-radius: 8px; margin-bottom: 20px; }
              .stat { font-size: 32px; font-weight: bold; }
              .label { color: #666; font-size: 14px; text-transform: uppercase; }
            </style>
          </head>
          <body>
            <h1>Instilify summary report</h1>
            <p class="label">Earnings, spend and ROI are all-time. The revenue chart on screen covers the last ${months} months.</p>
            <div class="card">
              <div class="label">Earned</div>
              <div class="stat">${figures.revenue}</div>
            </div>
            <div class="card">
              <div class="label">Spent</div>
              <div class="stat">${figures.spend}</div>
            </div>
            <div class="card">
              <div class="label">Campaigns</div>
              <div class="stat">${figures.campaigns}</div>
            </div>
            <div class="card">
              <div class="label">ROI</div>
              <div class="stat">${figures.roi}</div>
            </div>
          </body>
        </html>
      `;
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri);
    } catch (e: any) {
      showToast('error', 'Export Failed', e.message);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Reports</ScreenTitle>
        <PressableScale onPress={exportReport} style={s.backBtn} accessibilityLabel="Export this report">
          <Ionicons name="download-outline" size={20} color={palette.text} />
        </PressableScale>
      </View>

      {/* Period Selector */}
      <View style={s.periodRow}>
        {[3, 6, 12].map(m => (
          <PressableScale
            key={m}
            onPress={() => setMonths(m)}
            style={[s.periodChip, months === m && s.periodChipActive]}
            accessibilityRole="button"
            accessibilityLabel={`Show the last ${m} months`}
            accessibilityState={{ selected: months === m }}
          >
            <Text style={[s.periodText, months === m && s.periodTextActive]}>
              {m} months
            </Text>
          </PressableScale>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* KPI Cards */}
        {/* No `change` and no sparkline on any of these: nothing records a
            previous period, so an arrow would be invented — and every one of
            them used to be a green upward one over a hardcoded zero. All-time,
            because that is what `/analytics/dashboard` answers; the chart
            below is the part the month chips move. */}
        {!!summary && (
          <>
            <View style={s.kpiRow}>
              <StatCard label="Earned (all time)" value={figures.revenue} color={palette.mint} />
              <StatCard label="Spent (all time)" value={figures.spend} color={palette.primary} />
            </View>
            <View style={s.kpiRow}>
              <StatCard label="ROI" value={figures.roi} color={palette.amber} />
              <StatCard label="Creators worked with" value={figures.creators} color={palette.pink} />
            </View>
            <View style={s.kpiRow}>
              <StatCard label="Campaigns" value={figures.campaigns} color={palette.primary} />
              <StatCard label="Live now" value={figures.live} color={palette.mint} />
            </View>
          </>
        )}

        {/* Revenue Chart */}
        <Text style={s.sectionTitle}>Revenue Breakdown</Text>
        <View style={s.chartCard}>
          <BarChart
            data={chart.data}
            labels={chart.labels}
            color={palette.mint}
            height={120}
            showValues
          />
        </View>

        {/*
            "Campaign Performance" and "Top Performing Creators" stood here.
            Both mapped over a key of the `/reports` response — and `/reports`
            returned `{ reports: [] }`, so both rendered a heading over nothing,
            every time, for everybody.

            They are not removed because the data is impossible: campaign spend
            and per-creator earnings both exist. They are removed because a
            heading with nothing under it reads as "you have no campaigns"
            rather than "this was never built", and the second is the truth.
            `/analytics/campaigns/:id` answers the first of them per campaign
            when somebody wants to build it properly.
         */}

        {/* Quick Reports */}
        <Text style={s.sectionTitle}>Generate Report</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {/*
              One row, because there is one report.
          
              These were four — a campaign performance PDF, a creator roster CSV, a
              financial summary and a month-over-month growth report — and every one
              called the same `exportReport`, which builds a single PDF of revenue,
              campaigns and ROI for the selected period. So the CSV was not a CSV,
              the roster contained no creators, and the growth report was not month
              over month.
          
              The other three are real things to build, from data that exists. Until
              they are, one accurate row beats four labels naming documents nobody
              produces.
           */}
          {[
            { icon: 'cash-outline', label: 'Summary report', sub: 'PDF · earnings, spend, campaigns and ROI · all time' },
          ].map((report, i) => (
            <PressableScale
              onPress={exportReport}
              key={i}
              accessibilityRole="button"
              accessibilityLabel={`Download the ${report.label}`}
              style={s.reportRow}>
              <View style={s.reportIcon}>
                <Ionicons name={report.icon as any} size={18} color={palette.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.reportLabel}>{report.label}</Text>
                <Text style={s.reportSub}>{report.sub}</Text>
              </View>
              <Ionicons name="download-outline" size={18} color={palette.textDim} />
            </PressableScale>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  periodRow: {
    flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3,
    borderWidth: 1, borderColor: palette.border,
  },
  periodChip: { flex: 1, paddingVertical: spacing.sm, alignItems: 'center', borderRadius: radius.md },
  periodChipActive: { backgroundColor: alpha(palette.primary, 0.15) },
  periodText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  periodTextActive: { color: palette.primary },
  kpiRow: {
    flexDirection: 'row', gap: spacing.sm,
    paddingHorizontal: spacing.lg, marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md,
  },
  chartCard: {
    marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  campRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  campRank: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  campRankText: { fontSize: 12, fontWeight: '800' },
  campName: { fontSize: 14, fontWeight: '700', color: palette.text },
  campBrand: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  campROI: { fontSize: 16, fontWeight: '800' },
  campReach: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  creatorCard: {
    width: 130, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center',
    borderWidth: 1, borderColor: palette.border,
  },
  creatorAvatar: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 2,
    backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  creatorAvatarText: { fontSize: 18, fontWeight: '700' },
  creatorName: { fontSize: 13, fontWeight: '700', color: palette.text },
  creatorHandle: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  creatorStats: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm },
  creatorStat: { fontSize: 14, fontWeight: '800' },
  creatorStatLabel: { fontSize: 10, color: palette.textDim },
  creatorEarned: { fontSize: 12, fontWeight: '700', color: palette.mint, marginTop: spacing.xs },
  reportRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  reportIcon: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: alpha(palette.primary, 0.1), alignItems: 'center', justifyContent: 'center',
  },
  reportLabel: { fontSize: 14, fontWeight: '600', color: palette.text },
  reportSub: { fontSize: 11, color: palette.textDim, marginTop: 2 },
});

export default function ReportsScreen() {
  return (
          <ReportsScreenContent />
  );
}
