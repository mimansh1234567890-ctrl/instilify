import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { showToast } from '@/components/Toast';

import { alpha, gradients, palette } from '@/constants/theme';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { fromMinor, money } from '@/lib/money';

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

const transactions: Tx[] = [
  { id: 't1', desc: 'Nike escrow released', amount: '+₹2.5K', type: 'in', time: '2m ago', icon: 'arrow-down', range: 'This month' },
  { id: 't2', desc: 'Payout to ****4521', amount: '-₹5K', type: 'out', time: '1d ago', icon: 'arrow-up', range: 'This month' },
  { id: 't3', desc: 'Samsung invoice', amount: '+₹1.8K', type: 'in', time: '2d ago', icon: 'arrow-down', range: 'This month' },
  { id: 't4', desc: 'Platform fee (5%)', amount: '-₹125', type: 'out', time: '2d ago', icon: 'remove', range: 'This month' },
  { id: 't5', desc: 'Adidas milestone', amount: '+₹4K', type: 'in', time: '5d ago', icon: 'arrow-down', range: 'This month' },
  { id: 't6', desc: 'Creator payout', amount: '-₹3.2K', type: 'out', time: '1w ago', icon: 'arrow-up', range: 'Last month' },
  { id: 't7', desc: "L'Oréal deposit", amount: '+₹8K', type: 'in', time: '3w ago', icon: 'arrow-down', range: 'Last month' },
  { id: 't8', desc: 'Patagonia campaign settled', amount: '+₹18K', type: 'in', time: '2mo ago', icon: 'arrow-down', range: 'All time' },
];

export default function WalletScreen() {
  const router = useRouter();
  const [range, setRange] = useState<Range>('This month');

  // Real balance when the API is up; the seed figures otherwise, labelled so
  // demo numbers are never mistaken for a real wallet.
  const { data: balance, source } = useServerData(
    () => api.getBalance() as Promise<{ available: number; pending: number; escrow: number }>,
    { available: 4582000, pending: 1250000, escrow: 2800000 } // paise, matching the API
  );

  const [rangeOpen, setRangeOpen] = useState(false);

  // "All time" is cumulative, so it shows everything rather than only the
  // rows tagged with that label.
  const visible = range === 'All time' ? transactions : transactions.filter((t) => t.range === range);

  const showSheet = (title: string, message: string, icon: string, accent: string) =>
    router.push({ pathname: '/modal', params: { title, message, icon, accent } });

  const actions = [
    {
      icon: 'arrow-up' as const,
      label: 'Withdraw',
      color: palette.mint,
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
      color: palette.pink,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/invoices'); },
    },
  ];

  return (
    <ScrollView style={s.container} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
      {/* Balance Card */}
      <View style={s.balanceWrap}>
        <LinearGradient colors={gradients.balance} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.balanceCard}>
          {/* Decorative circles */}
          <View style={[s.deco, { top: -30, right: -20, width: 120, height: 120, backgroundColor: alpha(palette.primary, 0.08) }]} />
          <View style={[s.deco, { bottom: -40, left: 30, width: 100, height: 100, backgroundColor: alpha(palette.mint, 0.06) }]} />

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={s.balLabel}>Available Balance</Text>
            {source === 'offline' && (
              <View style={s.demoTag}><Text style={s.demoTagText}>DEMO</Text></View>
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
                <Text style={s.balStatLabel}>Escrow</Text>
                <Text style={s.balStatValue}>{money(fromMinor(balance.escrow))}</Text>
              </View>
            </View>
          </View>
        </LinearGradient>
      </View>

      {/* Action Buttons */}
      <View style={s.actions}>
        {actions.map((a) => (
          <TouchableOpacity key={a.label} style={s.actionBtn} activeOpacity={0.7} onPress={a.onPress}>
            <View style={[s.actionIcon, { backgroundColor: alpha(a.color, 0.09) }]}>
              <Ionicons name={a.icon} size={22} color={a.color} />
            </View>
            <Text style={s.actionLabel}>{a.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Transactions */}
      <View style={s.section}>
        <View style={s.sectionHeader}>
          <Text style={s.sectionTitle}>Transactions</Text>
          <TouchableOpacity style={s.monthBtn} onPress={() => setRangeOpen((v) => !v)} activeOpacity={0.7}>
            <Text style={s.monthText}>{range}</Text>
            <Ionicons name={rangeOpen ? 'chevron-up' : 'chevron-down'} size={14} color={palette.primary} />
          </TouchableOpacity>
        </View>

        {/* The range chip used to be a dead dropdown affordance. */}
        {rangeOpen && (
          <View style={s.rangeMenu}>
            {RANGES.map((r) => (
              <TouchableOpacity
                key={r}
                style={s.rangeItem}
                onPress={() => {
                  setRange(r);
                  setRangeOpen(false);
                }}>
                <Text style={[s.rangeText, r === range && { color: palette.primarySoft, fontWeight: '700' }]}>{r}</Text>
                {r === range && <Ionicons name="checkmark" size={16} color={palette.primary} />}
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={s.txCard}>
          {visible.length === 0 ? (
            <View style={s.empty}>
              <Ionicons name="receipt-outline" size={32} color={palette.textDisabled} />
              <Text style={s.emptyText}>No transactions in {range.toLowerCase()}.</Text>
            </View>
          ) : (
            visible.map((tx, i) => (
              <TouchableOpacity
                key={tx.id}
                style={[s.txItem, i === visible.length - 1 && { borderBottomWidth: 0 }]}
                activeOpacity={0.6}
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
              </TouchableOpacity>
            ))
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  balanceWrap: { paddingHorizontal: 20, marginTop: 8 },
  balanceCard: {
    borderRadius: 26,
    padding: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: alpha(palette.primary, 0.1),
  },
  deco: { position: 'absolute', borderRadius: 999 },
  demoTag: {
    backgroundColor: alpha(palette.amber, 0.14),
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  demoTagText: { color: palette.amber, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  balLabel: { color: palette.textFaint, fontSize: 13, fontWeight: '600' },
  balValue: { color: palette.text, fontSize: 48, fontWeight: '800', letterSpacing: -2, marginVertical: 8 },
  balRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 },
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

  actions: { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 24, gap: 12 },
  actionBtn: { flex: 1, alignItems: 'center', gap: 8 },
  actionIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: palette.textDim, fontSize: 12, fontWeight: '600' },

  section: { paddingHorizontal: 20 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionTitle: { color: palette.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.3 },
  monthBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: alpha(palette.primary, 0.1),
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  monthText: { color: palette.primary, fontSize: 12, fontWeight: '600' },

  rangeMenu: {
    backgroundColor: palette.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    marginBottom: 12,
    overflow: 'hidden',
  },
  rangeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  rangeText: { color: palette.textMuted, fontSize: 14, fontWeight: '500' },

  txCard: {
    backgroundColor: palette.surface,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: palette.border,
  },
  txItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: 16,
    gap: 12,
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
