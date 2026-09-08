import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { Rule, Sheet } from '@/components/Sheet';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { alpha, figure, gradients, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { fromMinor } from '@/lib/money';
import { shortDate } from '@/lib/dates';
import { invoiceStatus } from '@/lib/invoiceStatus';
import { api } from '@/lib/api';
import { EmptyState } from '@/components/EmptyState';
import { LoadFailed } from '@/components/LoadFailed';
import { money, moneyShort } from '../lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';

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
  /* Was `toISOString().slice(0, 10)`: ISO is the wire format, and it
     converts to UTC — a due date at 00:30 IST showed the day before. */
  const day = (d?: string | null) => shortDate(d);
  return {
    id: i.id,
    number: i.number,
    to: i.toUser?.name ?? 'Unknown',
    // `total` is BigInt paise. Rendering it as rupees showed every invoice a
    // hundred times its value, and the Paid/Pending summaries with it.
    amount: fromMinor(Number(i.total ?? 0)),
    /**
     * Overdue is derived, not read.
     *
     * `InvoiceStatus.OVERDUE` exists in the schema and nothing on the server
     * ever writes it — no scheduler, no transition, nothing. So an invoice
     * that genuinely passes its due date stays SENT for ever, and the Overdue
     * filter can only match a row somebody set by hand. Which is what had
     * happened: the demo invoice marked OVERDUE carried a due date three weeks
     * in the future, and the screen showed "Overdue" next to "Due 16 Sept" on
     * the 26th of August.
     *
     * Whether an unpaid invoice is late is a question its due date already
     * answers. Deriving it means the answer cannot go stale, and it is the
     * same reasoning as `checkProfileComplete` in lib/auth — a second stored
     * answer is the thing worth avoiding.
     */
    status: invoiceStatus(i),
    date: day(i.createdAt),
    dueDate: day(i.dueDate),
    campaign: i.campaign?.title ?? '—',
  };
}


const statusConfig: Record<string, { label: string; color: string }> = {
  DRAFT: { label: 'Draft', color: palette.textDim },
  SENT: { label: 'Sent', color: palette.blue },
  PAID: { label: 'Paid', color: palette.mint },
  OVERDUE: { label: 'Overdue', color: palette.danger },
  CANCELLED: { label: 'Cancelled', color: palette.textGhost },
  /* Both missing, and the lookup below had no fallback — so `config.label`
     was read off `undefined` and the whole list crashed. VIEWED is not an
     edge case: the server sets it the moment a recipient opens the invoice,
     which is the ordinary next thing that happens after SENT. */
  VIEWED: { label: 'Viewed', color: palette.blue },
  DISPUTED: { label: 'Disputed', color: palette.danger },
};

export default function InvoicesScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState('ALL');
  /**
   * Empty until the server answers, never seeded.
   *
   * This started as `MOCK_INVOICES` — three invoices billed to Nike India,
   * Samsung and L'Oréal, one of them marked OVERDUE — shown for the moment
   * before the fetch resolved, and permanently whenever it failed. A "demo"
   * tag beside a rupee figure owed by a real company is not a disclaimer
   * anyone reads; it is a screenshot waiting to happen. The empty state below
   * is the honest answer while there is nothing to show.
   */
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  /* `live` was two states doing the work of three: false meant both "still
     loading" and "the request failed", so a dropped connection rendered as
     "No invoices yet" — the same screen an account with none sees. */
  const [state, setState] = useState<'loading' | 'live' | 'failed'>('loading');
  const [nonce, setNonce] = useState(0);
  const live = state === 'live';
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setState('loading');
      try {
        const rows = (await api.getInvoices()) as ServerInvoice[];
        if (cancelled) return;
        setInvoices(rows.map(fromServer));
        setState('live');
      } catch {
        if (!cancelled) setState('failed');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const totalPaid = invoices.filter(i => i.status === 'PAID').reduce((s, i) => s + i.amount, 0);
  const totalPending = invoices.filter(i => ['SENT', 'OVERDUE'].includes(i.status)).reduce((s, i) => s + i.amount, 0);

  const filtered = filter === 'ALL' ? invoices : invoices.filter(i => i.status === filter);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Invoices</ScreenTitle>
        <PressableScale onPress={() => router.push('/invoice-create')} accessibilityLabel="New invoice">
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.addBtnGrad}>
            <Ionicons name="add" size={20} color={palette.onPrimary} />
          </LinearGradient>
        </PressableScale>
      </View>

      {/* Summary Cards */}
        {/* Hidden on failure: three zeros over a request that never answered. */}
        {state !== 'failed' && (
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
        )}

      {/* Filters */}
      {/* `flexGrow: 0` because this row is a direct child of a flex column:
          without it the ScrollView takes the height left over, and its chips
          stretch to fill it — five pills roughly 680px tall over an empty
          list. `alignItems` keeps each chip its own content's height. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginBottom: spacing.md, flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, alignItems: 'center' }}>
        {['ALL', 'PAID', 'SENT', 'OVERDUE', 'DRAFT'].map(f => (
          <PressableScale
            key={f}
            onPress={() => setFilter(f)}
            style={[s.filterChip, filter === f && s.filterChipActive]}
          >
            <Text style={[s.filterText, filter === f && s.filterTextActive]}>
              {f === 'ALL' ? 'All' : statusConfig[f]?.label || f}
            </Text>
          </PressableScale>
        ))}
      </ScrollView>

      {/* Invoice List */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40 }}>
        {state === 'failed' && (
          <LoadFailed what="your invoices" onRetry={() => setNonce((n) => n + 1)} />
        )}
        {state !== 'failed' && filtered.length === 0 && (
          <EmptyState
            icon="receipt-outline"
            title={filter === 'ALL' ? 'No invoices yet' : 'None in this filter'}
            subtitle={
              filter === 'ALL'
                ? 'Invoices you raise or receive show up here.'
                : 'Try another status, or clear the filter.'
            }
            {...(filter === 'ALL'
              ? { actionLabel: 'Create an invoice', onAction: () => router.push('/invoice-create') }
              : { actionLabel: 'Show all', onAction: () => setFilter('ALL') })}
          />
        )}
        {filtered.map(inv => {
          const config = statusConfig[inv.status] ?? {
            label: String(inv.status ?? 'Unknown'), color: palette.textDim,
          };
          return (
            <Sheet key={inv.id} style={s.sheetGap}>
            <PressableScale
              style={s.invoiceCard}
              onPress={() => router.push({ pathname: '/invoice-detail', params: { id: inv.id } })}>
              <View style={s.invoiceHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.invoiceNumber, figure]}>{inv.number}</Text>
                  <Text style={s.invoiceTo}>{inv.to}</Text>
                </View>
                {/*
                  The same stamped state as the detail sheet and the escrow
                  list, not a tinted pill. StatusBadge is built for ink — its
                  success and info variants are the mint and blue that go muddy
                  on cream — so the paper reading of a state stays here, in the
                  one vocabulary all three screens share: ink weight, and the
                  seal reserved for overdue.
                */}
                <Text
                  style={[
                    s.stampLabel,
                    inv.status === 'OVERDUE' && { color: identity.seal },
                    inv.status === 'PAID' && { color: onPaper.faint },
                  ]}>
                  {config.label.toUpperCase()}
                </Text>
              </View>

              <View style={s.invoiceMeta}>
                <View style={s.metaItem}>
                  <Ionicons name="rocket-outline" size={12} color={onPaper.faint} />
                  <Text style={s.metaText}>{inv.campaign}</Text>
                </View>
                <View style={s.metaItem}>
                  <Ionicons name="calendar-outline" size={12} color={onPaper.faint} />
                  <Text style={s.metaText}>Due {inv.dueDate}</Text>
                </View>
              </View>

              <Rule style={s.footRule} />
              <View style={s.invoiceFooter}>
                <Text style={[s.invoiceAmount, figure]}>{money(inv.amount)}</Text>
                <Ionicons name="chevron-forward" size={16} color={onPaper.faint} />
              </View>
            </PressableScale>
            </Sheet>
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
  addBtnGrad: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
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
  summaryValue: { fontSize: 20, fontWeight: '800', marginTop: spacing.xs },
  filterChip: { minHeight: 44, justifyContent: 'center',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderRadius: radius.pill, marginRight: spacing.sm,
    backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border,
  },
  filterChipActive: { minHeight: 44, justifyContent: 'center', backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  // Sheet owns the surface; this is padding only.
  // A run of sheets down a list. The gap is what lets each ply show.
  sheetGap: { marginBottom: spacing.md },
  invoiceCard: { padding: spacing.lg },
  invoiceHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md },
  invoiceNumber: { fontSize: 14, fontWeight: '700', color: onPaper.primary },
  invoiceTo: { fontSize: 12, color: onPaper.secondary, marginTop: 3 },
  stampLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 1.1, color: onPaper.primary, marginTop: 3 },
  invoiceMeta: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  metaText: { fontSize: 11.5, color: onPaper.secondary },
  footRule: { marginTop: spacing.md },
  invoiceFooter: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginTop: spacing.md,
  },
  // Ink, not mint. What is owed is a fact, not good news.
  invoiceAmount: { fontSize: 18, fontWeight: '800', color: onPaper.primary },
});
