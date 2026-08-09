import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { BarChart } from '@/components/Charts';
import { notReady } from '@/lib/actions';
import { moneyShort } from '../lib/money';

const { width } = Dimensions.get('window');

type Payout = {
  id: string;
  amount: string;
  method: string;
  status: 'completed' | 'processing' | 'failed';
  date: string;
  txnId: string;
  campaign?: string;
};

const PAYOUTS: Payout[] = [
  { id: '1', amount: '₹50,000', method: 'HDFC Bank ****4521', status: 'completed', date: '2026-08-06', txnId: 'TXN84729341', campaign: 'Summer Fashion' },
  { id: '2', amount: '₹35,000', method: 'UPI - mimansh@paytm', status: 'completed', date: '2026-08-03', txnId: 'TXN84729340', campaign: 'Tech Review' },
  { id: '3', amount: '₹25,000', method: 'PayPal', status: 'processing', date: '2026-08-07', txnId: 'TXN84729342', campaign: 'Beauty Series' },
  { id: '4', amount: '₹1,00,000', method: 'HDFC Bank ****4521', status: 'completed', date: '2026-07-28', txnId: 'TXN84729339', campaign: 'Gaming Launch' },
  { id: '5', amount: '₹20,000', method: 'UPI - mimansh@paytm', status: 'failed', date: '2026-07-25', txnId: 'TXN84729338' },
  { id: '6', amount: '₹45,000', method: 'HDFC Bank ****4521', status: 'completed', date: '2026-07-20', txnId: 'TXN84729337', campaign: 'Fitness Collab' },
  { id: '7', amount: '₹30,000', method: 'PayPal', status: 'completed', date: '2026-07-15', txnId: 'TXN84729336', campaign: 'Food Campaign' },
  { id: '8', amount: '₹75,000', method: 'HDFC Bank ****4521', status: 'completed', date: '2026-07-10', txnId: 'TXN84729335', campaign: 'Zara Collab' },
];

const statusConfig: Record<string, { color: string; icon: string; label: string }> = {
  completed: { color: palette.mint, icon: 'checkmark-circle', label: 'Completed' },
  processing: { color: palette.amber, icon: 'time', label: 'Processing' },
  failed: { color: palette.danger, icon: 'close-circle', label: 'Failed' },
};

export default function PayoutsScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');

  const filtered = filter === 'all' ? PAYOUTS : PAYOUTS.filter(p => p.status === filter);
  const totalPaid = PAYOUTS.filter(p => p.status === 'completed')
    .reduce((s, p) => s + parseInt(p.amount.replace(/[^0-9]/g, '')), 0);

  const monthlyData = [45, 75, 60, 105, 85, 125, 100, 155];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Payouts</Text>
        <TouchableOpacity onPress={() => notReady('Download', 'File export lands with the documents release.')} style={s.backBtn}>
          <Ionicons name="download-outline" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Summary */}
        <View style={s.summaryRow}>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.mint }]}>{moneyShort(totalPaid)}</Text>
            <Text style={s.summaryLabel}>Total Paid</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.amber }]}>₹25K</Text>
            <Text style={s.summaryLabel}>Processing</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.primary }]}>{PAYOUTS.length}</Text>
            <Text style={s.summaryLabel}>Payouts</Text>
          </View>
        </View>

        {/* Chart */}
        <View style={s.chartCard}>
          <Text style={s.chartTitle}>Payout Trend (in K)</Text>
          <BarChart data={monthlyData} labels={['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug']} color={palette.mint} height={100} showValues />
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'completed', 'processing', 'failed'].map(f => {
            const cfg = f === 'all' ? { color: palette.primary, label: 'All' } : statusConfig[f];
            return (
              <TouchableOpacity key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && { backgroundColor: alpha(cfg.color, 0.15), borderColor: cfg.color }]}>
                <Text style={[s.filterText, filter === f && { color: cfg.color }]}>{cfg.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Payout List */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(payout => {
            const cfg = statusConfig[payout.status];
            return (
              <TouchableOpacity onPress={() => notReady('Payout details')} key={payout.id} style={s.payoutCard} activeOpacity={0.7}>
                <View style={s.payoutHeader}>
                  <View style={[s.payoutIcon, { backgroundColor: alpha(cfg.color, 0.12) }]}>
                    <Ionicons name={cfg.icon as any} size={18} color={cfg.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.payoutAmount}>{payout.amount}</Text>
                    <Text style={s.payoutMethod}>{payout.method}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <View style={[s.statusBadge, { backgroundColor: alpha(cfg.color, 0.12) }]}>
                      <Text style={[s.statusText, { color: cfg.color }]}>{cfg.label}</Text>
                    </View>
                    <Text style={s.payoutDate}>{payout.date}</Text>
                  </View>
                </View>
                <View style={s.payoutFooter}>
                  <Text style={s.payoutTxn}>ID: {payout.txnId}</Text>
                  {payout.campaign && <Text style={s.payoutCampaign}>{payout.campaign}</Text>}
                </View>
                {payout.status === 'failed' && (
                  <TouchableOpacity onPress={() => notReady('Refresh')} style={s.retryBtn}>
                    <Ionicons name="refresh" size={14} color={palette.primary} />
                    <Text style={s.retryText}>Retry Payout</Text>
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
            );
          })}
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
  summaryRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  summaryCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  summaryValue: { fontSize: 18, fontWeight: '800' },
  summaryLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  chartCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg, borderWidth: 1, borderColor: palette.border },
  chartTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, marginBottom: spacing.md },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  payoutCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  payoutHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  payoutIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  payoutAmount: { fontSize: 16, fontWeight: '800', color: palette.text },
  payoutMethod: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  statusText: { fontSize: 10, fontWeight: '700' },
  payoutDate: { fontSize: 10, color: palette.textGhost, marginTop: 4 },
  payoutFooter: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  payoutTxn: { fontSize: 10, color: palette.textGhost, fontFamily: 'monospace' },
  payoutCampaign: { fontSize: 10, color: palette.primary, fontWeight: '600' },
  retryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.md, backgroundColor: alpha(palette.primary, 0.1), paddingVertical: 8, borderRadius: radius.md },
  retryText: { fontSize: 12, fontWeight: '700', color: palette.primary },
});
