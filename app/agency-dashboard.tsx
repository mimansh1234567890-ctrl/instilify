import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { StatCard, BarChart } from '@/components/Charts';
import { api } from '@/lib/api';
import { useFocusEffect } from 'expo-router';
import Toast from 'react-native-toast-message';

const { width } = Dimensions.get('window');

function AgencyDashboardContent() {
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getAgencyDashboard();
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load agency dashboard', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const overview = data?.overview || {
    totalSpend: '₹0',
    activeCampaigns: 0,
    rosterUtilization: '0%',
    pendingDeliverables: 0,
  };
  const recentActivity = data?.recentActivity || [];
  const chartData = data?.revenueChart || [];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <View style={s.headerTitleRow}>
          <Text style={s.headerTitle}>Agency HQ</Text>
          <View style={s.proBadge}><Text style={s.proText}>PARTNER</Text></View>
        </View>
        <TouchableOpacity style={s.iconBtn}><Ionicons name="notifications-outline" size={22} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Quick Actions */}
        <View style={s.actionRow}>
          {[
            { icon: 'business', label: 'Clients', route: '/agency-clients', color: palette.primary },
            { icon: 'people', label: 'Roster', route: '/agency-roster', color: palette.mint },
            { icon: 'receipt', label: 'Billing', route: '/agency-billing', color: palette.amber },
            { icon: 'stats-chart', label: 'Reports', route: '/reports', color: palette.indigo },
          ].map((action, i) => (
            <TouchableOpacity key={i} style={s.actionBtn} onPress={() => router.push(action.route as any)}>
              <LinearGradient colors={gradients.card} style={s.actionGradient} />
              <View style={[s.actionIcon, { backgroundColor: alpha(action.color, 0.1) }]}>
                <Ionicons name={action.icon as any} size={20} color={action.color} />
              </View>
              <Text style={s.actionLabel}>{action.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Aggregate Overview */}
        <Text style={s.sectionTitle}>Portfolio Overview</Text>
        <View style={s.statsGrid}>
          <StatCard label="Total Client Spend" value={overview.totalSpend} change="+12%" />
          <StatCard label="Active Campaigns" value={overview.activeCampaigns.toString()} />
          <StatCard label="Roster Utilization" value={overview.rosterUtilization} />
          <StatCard label="Pending Deliverables" value={overview.pendingDeliverables.toString()} />
        </View>

        {/* Revenue Chart */}
        <View style={s.chartSection}>
          <Text style={s.chartTitle}>Agency Revenue</Text>
          {chartData.length > 0 && <BarChart data={chartData} height={180} />}
        </View>

        {/* Recent Activity */}
        <Text style={s.sectionTitle}>Recent Activity</Text>
        <View style={s.activityList}>
          {recentActivity.length === 0 ? (
            <Text style={s.emptyText}>No recent activity.</Text>
          ) : (
            recentActivity.map((act: any, i: number) => (
              <View key={i} style={s.activityCard}>
                <View style={s.actIcon}>
                  <Ionicons name={act.type === 'campaign_launched' ? 'rocket' : 'checkmark-done'} size={18} color={palette.mint} />
                </View>
                <View style={s.actContent}>
                  <Text style={s.actText}>
                    <Text style={s.bold}>{act.brand}</Text> — {act.type === 'campaign_launched' ? 'Launched campaign with' : 'Approved deliverable from'} <Text style={s.bold}>{act.creator}</Text>
                  </Text>
                  <Text style={s.actTime}>{act.time}</Text>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headerTitle: { fontSize: 24, fontWeight: '700', color: palette.text, letterSpacing: -0.5 },
  proBadge: { backgroundColor: alpha(palette.primary, 0.2), paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  proText: { color: palette.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.surface, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.md, marginTop: spacing.md, marginBottom: spacing.xl },
  actionBtn: { width: (width - spacing.lg * 2 - spacing.md) / 4, alignItems: 'center', gap: spacing.sm, overflow: 'hidden', borderRadius: radius.md },
  actionGradient: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  actionIcon: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  actionLabel: { fontSize: 11, color: palette.text, fontWeight: '500' },
  
  sectionTitle: { fontSize: 18, fontWeight: '600', color: palette.text, marginLeft: spacing.lg, marginBottom: spacing.md, letterSpacing: -0.3 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.md, marginBottom: spacing.xl },
  
  chartSection: { marginHorizontal: spacing.lg, padding: spacing.lg, backgroundColor: palette.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.xl },
  chartTitle: { fontSize: 14, color: palette.textDim, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1, marginBottom: spacing.md },
  
  activityList: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  activityCard: { flexDirection: 'row', backgroundColor: palette.surface, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border, alignItems: 'center', gap: spacing.md, padding: spacing.md },
  actIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: alpha(palette.mint, 0.1), justifyContent: 'center', alignItems: 'center' },
  actContent: { flex: 1 },
  actText: { fontSize: 13, color: palette.text, lineHeight: 18 },
  bold: { fontWeight: '600', color: '#fff' },
  actTime: { fontSize: 11, color: palette.textDim, marginTop: 4 },
  emptyText: { color: palette.textDim, fontStyle: 'italic' },
});

export default function AgencyDashboardScreen() {
  return <AgencyDashboardContent />;
}
