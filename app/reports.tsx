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
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

function ReportsScreenContent() {
  const router = useRouter();
  const [period, setPeriod] = useState('month');
  const [reportData, setReportData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getReports();
          setReportData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load reports', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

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
            <h1>Instilify CRM & Revenue Report - ${period.toUpperCase()}</h1>
            <div class="card">
              <div class="label">Revenue</div>
              <div class="stat">${reportData?.revenue?.value || "₹0"}</div>
            </div>
            <div class="card">
              <div class="label">Campaigns</div>
              <div class="stat">${reportData?.campaigns?.value || "0"}</div>
            </div>
            <div class="card">
              <div class="label">ROI</div>
              <div class="stat">${reportData?.roi?.value || "0%"}</div>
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
        {['week', 'month', 'quarter', 'year'].map(p => (
          <PressableScale
            key={p}
            onPress={() => setPeriod(p)}
            style={[s.periodChip, period === p && s.periodChipActive]}
          >
            <Text style={[s.periodText, period === p && s.periodTextActive]}>
              {p[0].toUpperCase() + p.slice(1)}
            </Text>
          </PressableScale>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* KPI Cards */}
        {!!reportData && (
          <>
            <View style={s.kpiRow}>
              <StatCard label="Revenue" value={reportData.revenue?.value || "₹0"} change={reportData.revenue?.change || "0%"} changePositive sparkData={reportData.revenue?.sparkData || []} color={palette.mint} />
              <StatCard label="Campaigns" value={reportData.campaigns?.value || "0"} change={reportData.campaigns?.change || "0"} changePositive sparkData={reportData.campaigns?.sparkData || []} color={palette.primary} />
            </View>
            <View style={s.kpiRow}>
              <StatCard label="ROI" value={reportData.roi?.value || "0%"} change={reportData.roi?.change || "0%"} changePositive sparkData={reportData.roi?.sparkData || []} color={palette.amber} />
              <StatCard label="Creators" value={reportData.creators?.value || "0"} change={reportData.creators?.change || "0"} changePositive sparkData={reportData.creators?.sparkData || []} color={palette.pink} />
            </View>
          </>
        )}

        {/* Revenue Chart */}
        <Text style={s.sectionTitle}>Revenue Breakdown</Text>
        <View style={s.chartCard}>
          <BarChart
            data={reportData?.revenueChart?.data || []}
            labels={reportData?.revenueChart?.labels || []}
            color={palette.mint}
            height={120}
            showValues
          />
        </View>

        {/* Campaign Performance */}
        <Text style={s.sectionTitle}>Campaign Performance</Text>
        <View style={{ gap: spacing.sm, paddingHorizontal: spacing.lg }}>
          {(reportData?.campaignPerformance || []).map((camp: any, i: number) => (
            <View key={i} style={s.campRow}>
              <View style={[s.campRank, { backgroundColor: alpha(camp.color, 0.12) }]}>
                <Text style={[s.campRankText, { color: camp.color }]}>#{i + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.campName}>{camp.name}</Text>
                <Text style={s.campBrand}>{camp.brand} · {camp.spend}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[s.campROI, { color: camp.color }]}>{camp.roi}</Text>
                <Text style={s.campReach}>{camp.reach} reach</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Top Creators */}
        <Text style={s.sectionTitle}>Top Performing Creators</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {(reportData?.topCreators || []).map((creator: any, i: number) => (
            <View key={i} style={s.creatorCard}>
              <View style={[s.creatorAvatar, { borderColor: alpha(creator.color, 0.4) }]}>
                <Text style={[s.creatorAvatarText, { color: creator.color }]}>{creator.name[0]}</Text>
              </View>
              <Text style={s.creatorName}>{creator.name}</Text>
              <Text style={s.creatorHandle}>{creator.handle}</Text>
              <View style={s.creatorStats}>
                <Text style={[s.creatorStat, { color: creator.color }]}>{creator.engagement}</Text>
                <Text style={s.creatorStatLabel}>eng</Text>
              </View>
              <Text style={s.creatorEarned}>{creator.earned}</Text>
            </View>
          ))}
        </ScrollView>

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
            { icon: 'cash-outline', label: 'Summary report', sub: `PDF · revenue, campaigns and ROI · this ${period}` },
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
