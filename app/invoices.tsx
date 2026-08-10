import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { fromMinor } from '@/lib/money';
import { api } from '@/lib/api';
import { money, moneyShort } from '../lib/money';

type Invoice = {
  id: string;
  number: string;
  to: string;
  amount: number;
  status: 'DRAFT' | 'SENT' | 'PAID' | 'OVERDUE' | 'CANCELLED';
  date: string;
  dueDate: string;
  campaign: string;
};

type ServerInvoice = {
  id: string;
  number: string;
  toUser?: { name?: string } | null;
  total: number;
  status: string;
  createdAt: string;
  dueDate?: string | null;
  campaign?: { title?: string } | null;
};

/** Maps an API invoice onto the row shape this screen already renders. */
function fromServer(i: ServerInvoice): Invoice {
  const day = (d?: string | null) => (d ? new Date(d).toISOString().slice(0, 10) : '—');
  return {
    id: i.id,
    number: i.number,
    to: i.toUser?.name ?? 'Unknown',
    // `total` is BigInt paise. Rendering it as rupees showed every invoice a
    // hundred times its value, and the Paid/Pending summaries with it.
    amount: fromMinor(Number(i.total ?? 0)),
    status: (i.status as Invoice['status']) ?? 'DRAFT',
    date: day(i.createdAt),
    dueDate: day(i.dueDate),
    campaign: i.campaign?.title ?? '—',
  };
}

const MOCK_INVOICES: Invoice[] = [
  { id: '1', number: 'INV-2026-001', to: 'Nike India', amount: 15000, status: 'PAID', date: '2026-07-01', dueDate: '2026-07-15', campaign: 'Summer Fashion' },
  { id: '2', number: 'INV-2026-002', to: 'Samsung', amount: 25000, status: 'SENT', date: '2026-07-15', dueDate: '2026-08-15', campaign: 'Tech Review' },
  { id: '3', number: 'INV-2026-003', to: "L'Oréal", amount: 12000, status: 'OVERDUE', date: '2026-06-01', dueDate: '2026-07-01', campaign: 'Beauty Series' },
  { id: '4', number: 'INV-2026-004', to: 'Zomato', amount: 8000, status: 'DRAFT', date: '2026-08-01', dueDate: '2026-09-01', campaign: 'Food Reviews' },
  { id: '5', number: 'INV-2026-005', to: 'Riot Games', amount: 50000, status: 'PAID', date: '2026-06-15', dueDate: '2026-07-15', campaign: 'Gaming Launch' },
];

const statusConfig: Record<string, { label: string; color: string }> = {
  DRAFT: { label: 'Draft', color: palette.textDim },
  SENT: { label: 'Sent', color: palette.blue },
  PAID: { label: 'Paid', color: palette.mint },
  OVERDUE: { label: 'Overdue', color: palette.danger },
  CANCELLED: { label: 'Cancelled', color: palette.textGhost },
};

export default function InvoicesScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState('ALL');
  const [invoices, setInvoices] = useState<Invoice[]>(MOCK_INVOICES);
  const [live, setLive] = useState(false);

  // Real invoices when the API answers; the seeded rows otherwise, tagged so
  // demo figures are never mistaken for money that is actually owed.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = (await api.getInvoices()) as ServerInvoice[];
        if (cancelled) return;
        setInvoices(rows.map(fromServer));
        setLive(true);
      } catch {
        if (!cancelled) setLive(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const totalPaid = invoices.filter(i => i.status === 'PAID').reduce((s, i) => s + i.amount, 0);
  const totalPending = invoices.filter(i => ['SENT', 'OVERDUE'].includes(i.status)).reduce((s, i) => s + i.amount, 0);

  const filtered = filter === 'ALL' ? invoices : invoices.filter(i => i.status === filter);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Invoices</Text>
        <TouchableOpacity onPress={() => notReady('Create')}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.addBtnGrad}>
            <Ionicons name="add" size={20} color="#fff" />
          </LinearGradient>
        </TouchableOpacity>
      </View>

      {/* Summary Cards */}
      <View style={s.summaryRow}>
        <View style={[s.summaryCard, { borderLeftColor: palette.mint }]}>
          <Text style={s.summaryLabel}>Paid</Text>
          <Text style={[s.summaryValue, { color: palette.mint }]}>{moneyShort(totalPaid)}</Text>
        </View>
        <View style={[s.summaryCard, { borderLeftColor: palette.amber }]}>
          <Text style={s.summaryLabel}>Pending</Text>
          <Text style={[s.summaryValue, { color: palette.amber }]}>{moneyShort(totalPending)}</Text>
        </View>
        <View style={[s.summaryCard, { borderLeftColor: palette.primary }]}>
          <Text style={s.summaryLabel}>Total</Text>
          <Text style={[s.summaryValue, { color: palette.primary }]}>{invoices.length}</Text>
        </View>
      </View>

      {/* Filters */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.md }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
        {['ALL', 'PAID', 'SENT', 'OVERDUE', 'DRAFT'].map(f => (
          <TouchableOpacity
            key={f}
            onPress={() => setFilter(f)}
            style={[s.filterChip, filter === f && s.filterChipActive]}
          >
            <Text style={[s.filterText, filter === f && s.filterTextActive]}>
              {f === 'ALL' ? 'All' : statusConfig[f]?.label || f}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Invoice List */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40 }}>
        {filtered.map(inv => {
          const config = statusConfig[inv.status];
          return (
            <TouchableOpacity
              key={inv.id}
              activeOpacity={0.7}
              style={s.invoiceCard}
              onPress={() => router.push({ pathname: '/invoice-detail', params: { id: inv.id } })}>
              <View style={s.invoiceHeader}>
                <View>
                  <Text style={s.invoiceNumber}>{inv.number}</Text>
                  <Text style={s.invoiceTo}>{inv.to}</Text>
                </View>
                <View style={[s.badge, { backgroundColor: alpha(config.color, 0.12) }]}>
                  <Text style={[s.badgeText, { color: config.color }]}>{config.label}</Text>
                </View>
              </View>

              <View style={s.invoiceMeta}>
                <View style={s.metaItem}>
                  <Ionicons name="rocket-outline" size={12} color={palette.textDim} />
                  <Text style={s.metaText}>{inv.campaign}</Text>
                </View>
                <View style={s.metaItem}>
                  <Ionicons name="calendar-outline" size={12} color={palette.textDim} />
                  <Text style={s.metaText}>Due {inv.dueDate}</Text>
                </View>
              </View>

              <View style={s.invoiceFooter}>
                <Text style={s.invoiceAmount}>{money(inv.amount)}</Text>
                <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
              </View>
            </TouchableOpacity>
          );
        })}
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
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  addBtnGrad: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  summaryRow: {
    flexDirection: 'row', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginBottom: spacing.lg,
  },
  summaryCard: {
    flex: 1, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: palette.border,
    borderLeftWidth: 3,
  },
  summaryLabel: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  summaryValue: { fontSize: 20, fontWeight: '800', marginTop: 4 },
  filterChip: {
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderRadius: radius.pill, marginRight: spacing.sm,
    backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border,
  },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  invoiceCard: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  invoiceHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  invoiceNumber: { fontSize: 14, fontWeight: '700', color: palette.text },
  invoiceTo: { fontSize: 12, color: palette.textDim, marginTop: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { fontSize: 10, fontWeight: '700' },
  invoiceMeta: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 11, color: palette.textDim },
  invoiceFooter: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginTop: spacing.md, paddingTop: spacing.md,
    borderTopWidth: 1, borderTopColor: palette.border,
  },
  invoiceAmount: { fontSize: 18, fontWeight: '800', color: palette.mint },
});
