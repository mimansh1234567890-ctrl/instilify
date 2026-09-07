import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Appear, PressableScale } from '@/components/motion';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { showToast } from '@/components/Toast';

import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { useRole } from '@/lib/useRole';
import { fromMinor, money, moneyShort } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';
import { SealWatch } from '@/components/SealWatch';

type Range = 'This month' | 'Last month' | 'All time';

const RANGES: Range[] = ['This month', 'Last month', 'All time'];

type Tx = {
  id: string;
  desc: string;
  amount: string;
  type: 'in' | 'out';
  time: string;
  icon: keyof typeof Ionicons.glyphMap;
  range: Range;
};

/**
 * Maps one API transaction onto the row shape this screen renders.
 *
 * The list was eight hardcoded rows — Nike, Samsung, Patagonia — shown beside
 * a balance that could be real, so a creator with an empty wallet still saw a
 * month of invented earnings. `getTransactions` existed and was never called.
 */
function toRow(t: any): Tx {
  const minor = Number(t.netAmount ?? t.amount ?? 0);
  const incoming = minor >= 0;
  return {
    id: t.id,
    desc: t.description || t.type || 'Transaction',
    amount: `${incoming ? '+' : '-'}${moneyShort(Math.abs(fromMinor(minor)))}`,
    type: incoming ? 'in' : 'out',
    time: relativeTime(t.createdAt),
    icon: incoming ? 'arrow-down' : 'arrow-up',
    range: bucketFor(t.createdAt),
  };
}

function relativeTime(iso?: string): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.round(days / 7)}w ago`;
  return `${Math.round(days / 30)}mo ago`;
}

function bucketFor(iso?: string): Range {
  if (!iso) return 'All time';
  const then = new Date(iso);
  const now = new Date();
  const sameMonth = then.getFullYear() === now.getFullYear() && then.getMonth() === now.getMonth();
  if (sameMonth) return 'This month';
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  if (then.getFullYear() === last.getFullYear() && then.getMonth() === last.getMonth()) return 'Last month';
  return 'All time';
}

export default function WalletScreen() {
  const router = useRouter();
  const { canRunCampaigns } = useRole();
  const [range, setRange] = useState<Range>('This month');

  // Real balance when the API is up; the seed figures otherwise, labelled so
  // demo numbers are never mistaken for a real wallet.
  const { data: balance, source } = useServerData(
    () => api.getBalance() as Promise<{ available: number; pending: number; escrow: number; heldForYou: number }>,
    { available: 4582000, pending: 1250000, escrow: 2800000, heldForYou: 2660000 } // paise, matching the API
  );

  const [rangeOpen, setRangeOpen] = useState(false);

  const { data: txPage } = useServerData(
    () => api.getTransactions() as Promise<{ transactions: any[] }>,
    { transactions: [] }
  );
  const transactions: Tx[] = (txPage?.transactions ?? []).map(toRow);

  // "All time" is cumulative, so it shows everything rather than only the
  // rows tagged with that label.
  const visible = range === 'All time' ? transactions : transactions.filter((t) => t.range === range);

  const showSheet = (title: string, message: string, icon: string, accent: string) =>
    router.push({ pathname: '/modal', params: { title, message, icon, accent } });

  const actions = [
    {
      icon: 'arrow-up' as const,
      label: 'Withdraw',
      color: palette.brand,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/withdraw'); },
    },
    {
      icon: 'add' as const,
      label: 'Deposit',
      color: palette.primary,
      onPress: () =>
        showSheet('Add funds', 'Top up your escrow balance by card or bank transfer. Payment provider integration is in progress.', 'card-outline', palette.primary),
    },
    {
      icon: 'shield-checkmark' as const,
      label: 'Escrow',
      color: palette.amber,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/escrow'); },
    },
    {
      icon: 'receipt' as const,
      label: 'Invoices',
      color: palette.primaryLight,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/invoices'); },
    },
    {
      // The one screen where every figure is derived from the ledger, rather
      // than each screen computing its own answer.
      icon: 'stats-chart' as const,
      label: 'All money',
      color: palette.brandStrong,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/financial-centre'); },
    },
  ];

  return (
    <View style={s.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
      <ScreenTitle hidden>Wallet</ScreenTitle>
      {/* Balance Card */}
      <Appear index={0} style={s.balanceWrap}>
        <LinearGradient colors={gradients.balance} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.balanceCard}>
          {/* Decorative circles */}
          <View style={[s.deco, { top: -30, right: -20, width: 120, height: 120, backgroundColor: alpha(palette.primary, 0.08) }]} />
          <View style={[s.deco, { bottom: -40, left: 30, width: 100, height: 100, backgroundColor: alpha(palette.mint, 0.06) }]} />

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={s.balLabel}>Available Balance</Text>
            {/* `offline` used to be the only failure this tested for. Splitting
                a rejected session out of it as `expired` silently stopped this
                tag appearing for the case where the balance is most likely to
                be wrong, so it tests for anything that is not a real answer. */}
            {source !== 'server' && source !== 'loading' && (
              <View style={s.demoTag}>
                <Text style={s.demoTagText}>{source === 'expired' ? 'SIGNED OUT' : 'DEMO'}</Text>
              </View>
            )}
          </View>
          <Text style={s.balValue}>{money(fromMinor(balance.available))}</Text>

          <View style={s.balRow}>
            <View style={s.balStat}>
              <View style={[s.balDot, { backgroundColor: palette.amber }]} />
              <View>
                <Text style={s.balStatLabel}>Pending</Text>
                <Text style={s.balStatValue}>{money(fromMinor(balance.pending))}</Text>
              </View>
            </View>
            <View style={s.balDivider} />
            <View style={s.balStat}>
              <View style={[s.balDot, { backgroundColor: palette.primary }]} />
              <View>
                {/* `escrow` is brand-scoped in the API; a creator's held money
                    is `heldForYou`, net of the platform fee. Reading the first
                    for both roles showed creators ₹0 no matter what was held. */}
                <Text style={s.balStatLabel}>{canRunCampaigns ? 'Escrow' : 'Held for you'}</Text>
                <Text style={s.balStatValue}>
                  {money(fromMinor(canRunCampaigns ? balance.escrow : balance.heldForYou))}
                </Text>
              </View>
            </View>
          </View>
        </LinearGradient>
      </Appear>

      {/* Action Buttons */}
      <View style={s.actions}>
        {actions.map((a) => (
          <PressableScale key={a.label} style={s.actionBtn} onPress={a.onPress}>
            <View style={[s.actionIcon, { backgroundColor: alpha(a.color, 0.09) }]}>
              <Ionicons name={a.icon} size={22} color={a.color} />
            </View>
            <Text style={s.actionLabel}>{a.label}</Text>
          </PressableScale>
        ))}
      </View>

      {/* Transactions */}
      <View style={s.section}>
        <View style={s.sectionHeader}>
          <Text style={s.sectionTitle}>Transactions</Text>
          <PressableScale style={s.monthBtn} onPress={() => setRangeOpen((v) => !v)}>
            <Text style={s.monthText}>{range}</Text>
            <Ionicons name={rangeOpen ? 'chevron-up' : 'chevron-down'} size={14} color={palette.primary} />
          </PressableScale>
        </View>

        {/* The range chip used to be a dead dropdown affordance. */}
        {!!rangeOpen && (
          <View style={s.rangeMenu}>
            {RANGES.map((r) => (
              <PressableScale
                key={r}
                style={s.rangeItem}
                onPress={() => {
                  setRange(r);
                  setRangeOpen(false);
                }} accessibilityLabel="Apply this range">
                <Text style={[s.rangeText, r === range && { color: palette.primarySoft, fontWeight: '700' }]}>{r}</Text>
                {r === range && <Ionicons name="checkmark" size={16} color={palette.primary} />}
              </PressableScale>
            ))}
          </View>
        )}

        <View style={s.txCard}>
          {visible.length === 0 ? (
            <View style={s.empty}>
              <Ionicons name="receipt-outline" size={32} color={palette.textDim} />
              <Text style={s.emptyText}>No transactions in {range.toLowerCase()}.</Text>
            </View>
          ) : (
            visible.map((tx, i) => (
              <PressableScale
                key={tx.id}
                style={[s.txItem, i === visible.length - 1 && { borderBottomWidth: 0 }]}
                onPress={() =>
                  showSheet(
                    tx.desc,
                    `${tx.amount} · ${tx.time}\n${tx.type === 'in' ? 'Credited to your available balance.' : 'Debited from your available balance.'}`,
                    tx.type === 'in' ? 'arrow-down-circle' : 'arrow-up-circle',
                    tx.type === 'in' ? palette.mint : palette.danger
                  )
                }>
                <View style={[s.txIcon, { backgroundColor: alpha(tx.type === 'in' ? palette.mint : palette.danger, 0.1) }]}>
                  <Ionicons name={tx.icon} size={18} color={tx.type === 'in' ? palette.mint : palette.danger} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.txDesc}>{tx.desc}</Text>
                  <Text style={s.txTime}>{tx.time}</Text>
                </View>
                <Text style={[s.txAmount, { color: tx.type === 'in' ? palette.mint : palette.danger }]}>{tx.amount}</Text>
              </PressableScale>
            ))
          )}
        </View>
      </View>
      </ScrollView>

      {/*
        The mark, watching the money this screen is about.

        Its state is derived from the balance rather than chosen here — a
        creator sees eyes down on what is held for them, a brand on what is
        still in escrow. Neither has to read a word to know which.
      */}
      <SealWatch
        heldMinor={canRunCampaigns ? balance.escrow : balance.heldForYou}
        aboveTabBar
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  balanceWrap: { paddingHorizontal: spacing.xl, marginTop: spacing.sm },
  balanceCard: {
    borderRadius: 26,
    padding: spacing.xxl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: alpha(palette.primary, 0.1),
  },
  deco: { position: 'absolute', borderRadius: radius.pill },
  demoTag: {
    backgroundColor: alpha(palette.amber, 0.14),
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  demoTagText: { color: palette.amber, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  balLabel: { color: palette.textFaint, fontSize: 13, fontWeight: '600' },
  balValue: { color: palette.text, fontSize: 48, fontWeight: '800', letterSpacing: -2, marginVertical: spacing.sm },
  balRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginTop: spacing.md },
  balStat: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: palette.fill,
    borderRadius: 14,
    padding: 14,
  },
  balDot: { width: 8, height: 8, borderRadius: 4 },
  balStatLabel: { color: palette.textFaint, fontSize: 11, fontWeight: '600' },
  balStatValue: { color: palette.text, fontSize: 17, fontWeight: '700', marginTop: 1 },
  balDivider: { width: 1, height: 32, backgroundColor: palette.border },

  actions: { flexDirection: 'row', paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl, gap: spacing.md },
  actionBtn: { flex: 1, alignItems: 'center', gap: spacing.sm },
  actionIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: palette.textDim, fontSize: 12, fontWeight: '600' },

  section: { paddingHorizontal: spacing.xl },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionTitle: { color: palette.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.3 },
  monthBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: alpha(palette.primary, 0.1),
    borderRadius: 10,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  monthText: { color: palette.primary, fontSize: 12, fontWeight: '600' },

  rangeMenu: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  rangeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 13,
  },
  rangeText: { color: palette.textMuted, fontSize: 14, fontWeight: '500' },

  txCard: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: palette.border,
  },
  txItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: palette.borderSoft,
  },
  txIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  txDesc: { color: palette.text, fontSize: 14, fontWeight: '600' },
  txTime: { color: palette.textGhost, fontSize: 12, marginTop: 2, fontWeight: '500' },
  txAmount: { fontSize: 16, fontWeight: '700', letterSpacing: -0.3 },

  empty: { alignItems: 'center', paddingVertical: 34, gap: 10 },
  emptyText: { color: palette.textGhost, fontSize: 13 },
});
