import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { BarChart } from '@/components/Charts';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

function RevenueAnalyticsScreenContent() {
  const router = useRouter();
  const [period, setPeriod] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [loading, setLoading] = React.useState(true);
  const [data, setData] = React.useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getRevenueAnalytics(period);
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load analytics', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [period])
  );

  const monthlyRevenue = data?.monthlyRevenue || [];
  const monthLabels = data?.monthLabels || ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const kpis = data?.kpis || [
    { label: 'Total Revenue', value: '₹0', change: '-', changeColor: palette.textDim, icon: 'trending-up' },
    { label: 'Avg Deal Size', value: '₹0', change: '-', changeColor: palette.textDim, icon: 'bar-chart' },
    { label: 'Active Deals', value: '0', change: '-', changeColor: palette.textDim, icon: 'briefcase' },
    { label: 'Conversion', value: '0%', change: '-', changeColor: palette.textDim, icon: 'checkmark-circle' },
  ];
  const platformBreakdown = data?.platformBreakdown || [];
  const topClients = data?.topClients || [];
  const revenueStreams = data?.revenueStreams || [];

  const exportData = async () => {
    try {
      setLoading(true);
      const html = `
        <html>
          <head>
            <style>
              body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 40px; color: #333; }
              h1 { color: #000; font-size: 24px; border-bottom: 2px solid #333; padding-bottom: 10px; }
              h2 { font-size: 18px; margin-top: 30px; }
              table { width: 100%; border-collapse: collapse; margin-top: 20px; }
              th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
              th { background-color: #f4f4f4; color: #333; font-weight: bold; text-transform: uppercase; font-size: 12px; }
              td { font-size: 14px; }
            </style>
          </head>
          <body>
            <h1>Revenue Analytics (${period})</h1>
            
            <h2>Key Performance Indicators</h2>
            <table>
              <tr><th>Metric</th><th>Value</th><th>Change (YoY)</th></tr>
              ${kpis.map((k: any) => `<tr><td>${k.label}</td><td>${k.value}</td><td>${k.change}</td></tr>`).join('')}
            </table>
            
            <h2>Top Clients</h2>
            <table>
              <tr><th>Rank</th><th>Client</th><th>Deals</th><th>Revenue</th></tr>
              ${topClients.map((c: any, i: number) => `<tr><td>#${i + 1}</td><td>${c.name}</td><td>${c.deals}</td><td>${c.revenue}</td></tr>`).join('')}
            </table>
            
            <h2>Platform Breakdown</h2>
            <table>
              <tr><th>Platform</th><th>Revenue</th><th>Percentage</th></tr>
              ${platformBreakdown.map((p: any) => `<tr><td>${p.platform}</td><td>${p.revenue}</td><td>${p.pct}%</td></tr>`).join('')}
            </table>
          </body>
        </html>
      `;
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf', dialogTitle: 'Export Revenue Analytics' });
    } catch (e) {
      showToast('error', 'Export Failed', 'Could not generate report');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Revenue Analytics</ScreenTitle>
        <PressableScale onPress={exportData} style={s.backBtn} accessibilityLabel="Export revenue data"><Ionicons name="download-outline" size={18} color={palette.text} /></PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Period Toggle */}
        <View style={s.toggleRow}>
          {(['monthly', 'quarterly', 'yearly'] as const).map(p => (
            <PressableScale key={p} onPress={() => setPeriod(p)} style={[s.toggleBtn, period === p && s.toggleBtnActive]}>
              <Text style={[s.toggleText, period === p && s.toggleTextActive]}>{p.charAt(0).toUpperCase() + p.slice(1)}</Text>
            </PressableScale>
          ))}
        </View>

        {/* KPIs */}
        <View style={s.kpiGrid}>
          {kpis.map((kpi: any, i: number) => (
            <View key={i} style={s.kpiCard}>
              <View style={[s.kpiIcon, { backgroundColor: alpha(palette.primary, 0.1) }]}>
                <Ionicons name={kpi.icon as any} size={14} color={palette.primary} />
              </View>
              <Text style={s.kpiLabel}>{kpi.label}</Text>
              <Text style={s.kpiValue}>{kpi.value}</Text>
              <Text style={[s.kpiChange, { color: kpi.changeColor || palette.mint }]}>{kpi.change} YoY</Text>
            </View>
          ))}
        </View>

        {/* Revenue Chart */}
        <Text style={s.sectionTitle}>Monthly Revenue (₹ Lakhs)</Text>
        <View style={s.chartCard}>
          <BarChart data={monthlyRevenue} labels={monthLabels} color={palette.primary} height={120} showValues />
        </View>

        {/* Platform Breakdown */}
        <Text style={s.sectionTitle}>Revenue by Platform</Text>
        <View style={s.card}>
          {platformBreakdown.map((p: any, i: number) => (
            <View key={i} style={[s.platformRow, i > 0 && { marginTop: spacing.md }]}>
              <View style={[s.platformIcon, { backgroundColor: alpha(p.color || palette.textDim, 0.12) }]}>
                <Ionicons name={p.icon as any} size={16} color={p.color || palette.textDim} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.platformName}>{p.platform}</Text>
                <View style={s.platformBar}>
                  <View style={[s.platformBarFill, { width: `${p.pct}%`, backgroundColor: p.color || palette.textDim }]} />
                </View>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.platformRevenue}>{p.revenue}</Text>
                <Text style={s.platformPct}>{p.pct}%</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Top Clients */}
        <Text style={s.sectionTitle}>Top Clients</Text>
        <View style={s.card}>
          {topClients.map((c: any, i: number) => (
            <View key={i} style={[s.clientRow, i > 0 && { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border }]}>
              <Text style={s.clientRank}>#{i + 1}</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.clientName}>{c.name}</Text>
                <Text style={s.clientDeals}>{c.deals} deals</Text>
              </View>
              <Text style={s.clientRevenue}>{c.revenue}</Text>
            </View>
          ))}
        </View>

        {/* Revenue Streams */}
        <Text style={s.sectionTitle}>Revenue Streams</Text>
        <View style={s.card}>
          <View style={s.streamBar}>
            {revenueStreams.map((r: any, i: number) => (
              <View key={i} style={[s.streamSegment, { width: `${r.pct}%`, backgroundColor: r.color || palette.primary }]} />
            ))}
          </View>
          {revenueStreams.map((r: any, i: number) => (
            <View key={i} style={[s.streamRow, i > 0 && { marginTop: spacing.sm }]}>
              <View style={[s.streamDot, { backgroundColor: r.color || palette.primary }]} />
              <Text style={s.streamType}>{r.type}</Text>
              <Text style={s.streamAmount}>{r.amount}</Text>
              <Text style={s.streamPct}>{r.pct}%</Text>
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
  toggleRow: { flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3, borderWidth: 1, borderColor: palette.border },
  toggleBtn: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.md, alignItems: 'center' },
  toggleBtnActive: { backgroundColor: alpha(palette.primary, 0.15) },
  toggleText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  toggleTextActive: { color: palette.primary },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  kpiCard: { width: (width - spacing.lg * 2 - spacing.sm) / 2, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  kpiIcon: { width: 28, height: 28, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  kpiLabel: { fontSize: 9, color: palette.textDim, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  kpiValue: { fontSize: 20, fontWeight: '800', color: palette.text, marginTop: 2 },
  kpiChange: { fontSize: 10, fontWeight: '600', marginTop: spacing.xs },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  chartCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  platformRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  platformIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  platformName: { fontSize: 12, fontWeight: '600', color: palette.text, marginBottom: spacing.xs },
  platformBar: { height: 4, backgroundColor: palette.surfaceHigh, borderRadius: 2, overflow: 'hidden' },
  platformBarFill: { height: 4, borderRadius: 2 },
  platformRevenue: { fontSize: 13, fontWeight: '700', color: palette.text },
  platformPct: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  clientRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  clientRank: { fontSize: 11, fontWeight: '800', color: palette.textGhost, width: 24 },
  clientName: { fontSize: 13, fontWeight: '600', color: palette.text },
  clientDeals: { fontSize: 10, color: palette.textDim, marginTop: 1 },
  clientRevenue: { fontSize: 13, fontWeight: '700', color: palette.mint },
  streamBar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, marginBottom: spacing.lg },
  streamSegment: { height: 10, borderRadius: 5 },
  streamRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  streamDot: { width: 8, height: 8, borderRadius: 4 },
  streamType: { flex: 1, fontSize: 12, color: palette.textDim },
  streamAmount: { fontSize: 12, fontWeight: '600', color: palette.text },
  streamPct: { fontSize: 11, fontWeight: '700', color: palette.textGhost, width: 32, textAlign: 'right' },
});

export default function RevenueAnalyticsScreen() {
  return (
          <RevenueAnalyticsScreenContent />
  );
}
