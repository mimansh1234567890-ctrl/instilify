import React, { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { Rule, Sheet } from '@/components/Sheet';
import { EmptyState } from '@/components/EmptyState';
import { alpha, figure, gradients, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { fromMinor, money } from '@/lib/money';
import { moneyShort } from '../lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';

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

const statusConfig: Record<string, { color: string; icon: string; label: string }> = {
  completed: { color: palette.mint, icon: 'checkmark-circle', label: 'Completed' },
  processing: { color: palette.amber, icon: 'time', label: 'Processing' },
  failed: { color: palette.danger, icon: 'close-circle', label: 'Failed' },
};

/*
  The three states on paper.

  Completed is the ordinary case — most of this list, most of the time — and on
  a receipt the ordinary case is quiet: the money arrived, which is what was
  supposed to happen. Failed takes the seal, because it is the only row here
  that needs a hand on the shoulder, and it is the one a creator opens this
  screen to find.
*/
const paperStatus: Record<string, { tone: string; heavy: boolean }> = {
  completed: { tone: onPaper.secondary, heavy: false },
  processing: { tone: onPaper.primary, heavy: true },
  failed: { tone: identity.seal, heavy: true },
};

/** `TransactionStatus` onto the three states this screen renders. */
const FROM_SERVER: Record<string, string> = {
  COMPLETED: 'completed',
  PENDING: 'processing',
  PROCESSING: 'processing',
  FAILED: 'failed',
  REVERSED: 'failed',
};

export default function PayoutsScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');

  /**
   * This creator's actual payouts.
   *
   * The screen was a hardcoded list — ₹50,000 to "HDFC Bank ****4521", a
   * PayPal row, eight completed transactions belonging to nobody — and it sat
   * one tap from the real Withdraw form, on the money path, reachable from
   * Settings. Someone would have read their own balance next to somebody
   * else's invented history.
   *
   * `GET /wallet/transactions` has existed the whole time.
   */
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res: any = await api.getTransactions();
      const list: any[] = res?.transactions ?? res ?? [];
      setRows(
        list
          .filter((t) => t.type === 'PAYOUT' || t.type === 'WITHDRAWAL')
          .map((t) => ({
            id: t.id,
            // Amounts are negative on the way out; the sign is the direction,
            // not part of the figure.
            amount: money(fromMinor(Math.abs(Number(t.amount ?? 0)))),
            method: t.providerTxId ? `Ref ${String(t.providerTxId).slice(-10)}` : 'Bank transfer',
            status: FROM_SERVER[t.status] ?? 'processing',
            date: String(t.createdAt ?? '').slice(0, 10),
            txnId: t.providerTxId ?? t.id,
            campaign: t.description ?? '',
          })),
      );
    } catch {
      // Leave it empty rather than falling back to invented rows.
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const filtered = filter === 'all' ? rows : rows.filter((p) => p.status === filter);
  const sumOf = (status: string) =>
    rows
      .filter((p) => p.status === status)
      .reduce((sum, p) => sum + parseInt(String(p.amount).replace(/[^0-9]/g, '') || '0', 10), 0);

  const totalPaid = sumOf('completed');
  /**
   * Computed from the same rows as everything beside it.
   *
   * This card read a hardcoded `₹25K` while the two either side of it were
   * derived from `api.getTransactions()` — which is the worst kind of invented
   * figure, because its neighbours make it look measured.
   */
  const processing = sumOf('pending') + sumOf('processing');

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Payouts</ScreenTitle>
        <View style={s.backBtn} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Summary */}
        <View style={s.summaryRow}>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.mint }]}>{moneyShort(totalPaid)}</Text>
            <Text style={s.summaryLabel}>Total Paid</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.amber }]}>{moneyShort(processing)}</Text>
            <Text style={s.summaryLabel}>Processing</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.primary }]}>{rows.length}</Text>
            <Text style={s.summaryLabel}>Payouts</Text>
          </View>
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'completed', 'processing', 'failed'].map(f => {
            const cfg = f === 'all' ? { color: palette.primary, label: 'All' } : statusConfig[f];
            return (
              <PressableScale key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && { backgroundColor: alpha(cfg.color, 0.15), borderColor: cfg.color }]}>
                <Text style={[s.filterText, filter === f && { color: cfg.color }]}>{cfg.label}</Text>
              </PressableScale>
            );
          })}
        </ScrollView>

        {/* Payout List */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {/*
            * `filtered.map` had no empty branch, so an account with no payouts
            * — or a filter that matches none — got three zeroed tiles, a row of
            * chips, and then two thirds of a screen of nothing. Rendered, it
            * reads as a screen that failed to load rather than one with nothing
            * to show.
            */}
          {filtered.length === 0 && (
            <EmptyState
              icon="cash-outline"
              title={filter === 'all' ? 'No payouts yet' : `No ${filter} payouts`}
              subtitle={
                filter === 'all'
                  ? 'Money reaches your bank after a brand releases it from escrow. Withdraw an available balance to start one.'
                  : 'Nothing here under this filter. Try All to see every payout.'
              }
              {...(filter === 'all'
                ? { actionLabel: 'Go to withdraw', onAction: () => router.push('/withdraw') }
                : { actionLabel: 'Show all', onAction: () => setFilter('all') })}
            />
          )}
          {filtered.map(payout => {
            const cfg = statusConfig[payout.status];
            const ps = paperStatus[payout.status] ?? paperStatus.completed;
            // A View, not a pressable: this card has no action of its own, and
            // as a TouchableOpacity it competed with the Retry button inside it.
            return (
              <Sheet key={payout.id} style={s.payoutCard}>
                <View style={s.payoutHeader}>
                  {/* The tinted icon puck is gone. On paper a state is drawn in
                      ink at the size it deserves, and a 40px coloured square
                      beside every row was giving Completed the same visual
                      weight as Failed. */}
                  <Ionicons name={cfg.icon as any} size={17} color={ps.tone} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.payoutAmount, figure]}>{payout.amount}</Text>
                    <Text style={s.payoutMethod}>{payout.method}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[s.statusText, { color: ps.tone, fontWeight: ps.heavy ? '800' : '600' }]}>
                      {cfg.label.toUpperCase()}
                    </Text>
                    <Text style={s.payoutDate}>{payout.date}</Text>
                  </View>
                </View>
                <Rule style={s.footRule} />
                <View style={s.payoutFooter}>
                  {/* `fontFamily: 'monospace'` used to sit here. There is no
                      family by that name on iOS, so the reference silently fell
                      back to the system face and the transaction id — the one
                      string on this screen a person reads out to support
                      character by character — was never monospaced at all.
                      `figure` points at SpaceMono, which the app actually
                      bundles. */}
                  <Text style={[s.payoutTxn, figure]}>{payout.txnId}</Text>
                  {!!payout.campaign && <Text style={s.payoutCampaign}>{payout.campaign}</Text>}
                </View>
                {payout.status === 'failed' && (
                  <PressableScale onPress={load} style={s.retryBtn}>
                    <Ionicons name="refresh" size={14} color={identity.paper} />
                    <Text style={s.retryText}>Retry payout</Text>
                  </PressableScale>
                )}
              </Sheet>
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
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  summaryRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  summaryCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  summaryValue: { fontSize: 18, fontWeight: '800' },
  summaryLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  filterChip: { paddingHorizontal: spacing.lg, minHeight: 44, justifyContent: 'center', borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  payoutCard: { padding: spacing.lg },
  footRule: { marginTop: spacing.md },
  payoutHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },

  payoutAmount: { fontSize: 16.5, fontWeight: '800', color: onPaper.primary },
  payoutMethod: { fontSize: 11.5, color: onPaper.secondary, marginTop: 3 },

  statusText: { fontSize: 9.5, letterSpacing: 1 },
  payoutDate: { fontSize: 10.5, color: onPaper.faint, marginTop: 5 },
  payoutFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.md },
  payoutTxn: { fontSize: 10.5, color: onPaper.faint },
  payoutCampaign: { fontSize: 10.5, color: onPaper.secondary, fontWeight: '600' },
  retryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.md, backgroundColor: identity.ink, paddingVertical: 11, borderRadius: 3 },
  retryText: { fontSize: 12.5, fontWeight: '700', color: identity.paper },
});
