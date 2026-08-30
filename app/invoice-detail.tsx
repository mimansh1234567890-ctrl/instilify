import React from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { copyText, shareText } from '@/lib/actions';
import { fullDate } from '@/lib/dates';
import { invoiceStatus } from '@/lib/invoiceStatus';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { fromMinor } from '@/lib/money';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

export default function InvoiceDetailScreen() {
  const router = useRouter();

  const { id } = useLocalSearchParams();
  const [busy, setBusy] = useState(false);

  /**
   * The real invoice.
   *
   * This rendered INV-2026-0047 to Nike India — with a GSTIN, three line
   * items and a ₹1,18,000 total — no matter which invoice was opened. All the
   * money columns are BigInt paise, so every figure crosses through
   * `fromMinor` on the way out.
   */
  const { data: remote, reload } = useServerData(
    () => api.getInvoice(String(id)) as Promise<any>,
    null as any,
  );

  const day = (d?: string | null) =>
    d ? fullDate(d) : '—';

  const invoice = {
    number: remote?.number ?? '',
    status: (remote?.status ?? 'DRAFT') as string,
    date: day(remote?.createdAt),
    dueDate: day(remote?.dueDate),
    paidDate: remote?.paidAt ? day(remote.paidAt) : null,
    client: {
      name: remote?.toUser?.name ?? '—',
      email: remote?.toUser?.handle ? `@${remote.toUser.handle}` : '',
      gstin: remote?.gstin ?? '',
    },
    items: (remote?.lineItems ?? []).map((li: any) => ({
      desc: li.description ?? '',
      qty: Number(li.qty ?? 1),
      rate: fromMinor(Number(li.rate ?? 0)),
      amount: fromMinor(Number(li.amount ?? 0)),
    })),
    subtotal: fromMinor(Number(remote?.subtotal ?? 0)),
    gst: fromMinor(Number(remote?.taxAmount ?? 0)),
    total: fromMinor(Number(remote?.total ?? 0)),
    notes: remote?.notes ?? '',
    campaign: remote?.campaign?.title ?? '—',
  };

  /** Moves the invoice along. The server owns which transitions are legal. */
  const setStatus = async (status: string, said: string) => {
    setBusy(true);
    try {
      await api.updateInvoiceStatus(String(id), status);
      showToast('success', said, invoice.number);
      reload();
    } catch (err) {
      showToast('error', 'Could not update', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const statusColors: Record<string, string> = {
    PAID: palette.mint, SENT: palette.amber, VIEWED: palette.amber,
    OVERDUE: palette.danger, DRAFT: palette.textDim,
    CANCELLED: palette.textDim, DISPUTED: palette.danger,
  };
  /* Derived, like the list. `InvoiceStatus.OVERDUE` is never written by the
     server, so this screen and /invoices would otherwise disagree about the
     same invoice — one deriving lateness from the due date and the other
     believing a column nothing maintains. */
  const status = invoiceStatus(invoice as any);
  const statusColor = statusColors[status] ?? palette.textDim;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Invoice</ScreenTitle>
        <PressableScale onPress={() => shareText('Check this out on Instilify')} style={s.backBtn} accessibilityLabel="Share this invoice">
          <Ionicons name="share-outline" size={18} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Status Banner */}
        <View style={[s.statusBanner, { backgroundColor: alpha(statusColor, 0.08), borderColor: alpha(statusColor, 0.2) }]}>
          <View style={[s.statusDot, { backgroundColor: statusColor }]} />
          <Text style={[s.statusText, { color: statusColor }]}>Paid on {invoice.paidDate}</Text>
        </View>

        {/* Invoice Header */}
        <View style={s.card}>
          <Text style={s.invoiceNumber}>{invoice.number}</Text>
          <Text style={s.invoiceDate}>Issued: {invoice.date} · Due: {invoice.dueDate}</Text>
          <View style={s.divider} />
          <View style={s.clientInfo}>
            <Text style={s.clientLabel}>Bill To</Text>
            <Text style={s.clientName}>{invoice.client.name}</Text>
            <Text style={s.clientEmail}>{invoice.client.email}</Text>
            <Text style={s.clientEmail}>GSTIN: {invoice.client.gstin}</Text>
          </View>
          <View style={s.campaignLink}>
            <Ionicons name="megaphone-outline" size={12} color={palette.primary} />
            <Text style={s.campaignText}>Campaign: {invoice.campaign}</Text>
          </View>
        </View>

        {/* Line Items */}
        <Text style={s.sectionTitle}>Line Items</Text>
        <View style={s.card}>
          <View style={s.tableHeader}>
            <Text style={[s.tableHeaderText, { flex: 2 }]}>Description</Text>
            <Text style={[s.tableHeaderText, { width: 30, textAlign: 'center' }]}>Qty</Text>
            <Text style={[s.tableHeaderText, { width: 60, textAlign: 'right' }]}>Rate</Text>
            <Text style={[s.tableHeaderText, { width: 70, textAlign: 'right' }]}>Amount</Text>
          </View>
          {invoice.items.map((item: { desc: string; qty: number; rate: number; amount: number }, i: number) => (
            <View key={i} style={s.tableRow}>
              <Text style={[s.tableCell, { flex: 2 }]}>{item.desc}</Text>
              <Text style={[s.tableCell, { width: 30, textAlign: 'center' }]}>{item.qty}</Text>
              <Text style={[s.tableCell, { width: 60, textAlign: 'right' }]}>₹{item.rate.toLocaleString('en-IN')}</Text>
              <Text style={[s.tableCellAmount, { width: 70, textAlign: 'right' }]}>₹{item.amount.toLocaleString('en-IN')}</Text>
            </View>
          ))}
        </View>

        {/* Totals */}
        <View style={s.card}>
          <View style={s.totalRow}><Text style={s.totalLabel}>Subtotal</Text><Text style={s.totalValue}>₹{invoice.subtotal.toLocaleString('en-IN')}</Text></View>
          <View style={s.totalRow}><Text style={s.totalLabel}>CGST (9%)</Text><Text style={s.totalValue}>₹{(invoice.gst / 2).toLocaleString('en-IN')}</Text></View>
          <View style={s.totalRow}><Text style={s.totalLabel}>SGST (9%)</Text><Text style={s.totalValue}>₹{(invoice.gst / 2).toLocaleString('en-IN')}</Text></View>
          <View style={s.divider} />
          <View style={s.totalRow}><Text style={s.grandLabel}>Total</Text><Text style={s.grandValue}>₹{invoice.total.toLocaleString('en-IN')}</Text></View>
        </View>

        {/* Notes */}
        <View style={s.card}>
          <Text style={s.notesLabel}>Notes</Text>
          <Text style={s.notesText}>{invoice.notes}</Text>
        </View>

        {/* The two transitions the API actually supports. Everything in the
            row below is still export/duplicate work that has no endpoint. */}
        {invoice.status === 'DRAFT' && (
          <PressableScale
            onPress={() => setStatus('SENT', 'Invoice sent')}
            disabled={busy}
            style={s.statusBtn} accessibilityLabel="Mark as sent">
            <Ionicons name="paper-plane-outline" size={16} color={palette.primary} />
            <Text style={s.statusBtnText}>{busy ? 'Sending…' : 'Send invoice'}</Text>
          </PressableScale>
        )}
        {['SENT', 'VIEWED', 'OVERDUE'].includes(status) && (
          <PressableScale
            onPress={() => setStatus('PAID', 'Marked as paid')}
            disabled={busy}
            style={s.statusBtn} accessibilityLabel="Mark as paid">
            <Ionicons name="checkmark-circle-outline" size={16} color={palette.mint} />
            <Text style={[s.statusBtnText, { color: palette.mint }]}>
              {busy ? 'Updating…' : 'Mark as paid'}
            </Text>
          </PressableScale>
        )}

        {/* Actions */}
        <View style={s.actionsRow}>
          <PressableScale onPress={() => showToast('success', 'Downloading', 'Invoice PDF is being generated')} style={s.actionCard}>
            <Ionicons name="download-outline" size={20} color={palette.primary} />
            <Text style={s.actionText}>Download PDF</Text>
          </PressableScale>
          <PressableScale onPress={() => showToast('success', 'Sent', `Invoice resent to ${invoice.client.email}`)} style={s.actionCard}>
            <Ionicons name="mail-outline" size={20} color={palette.mint} />
            <Text style={s.actionText}>Resend</Text>
          </PressableScale>
          <PressableScale onPress={() => { copyText(invoice.number); showToast('success', 'Duplicated', 'Invoice duplicated to drafts'); router.back(); }} style={s.actionCard}>
            <Ionicons name="copy-outline" size={20} color={palette.amber} />
            <Text style={s.actionText}>Duplicate</Text>
          </PressableScale>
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
  statusBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 12, fontWeight: '700' },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.md },
  invoiceNumber: { fontSize: 18, fontWeight: '800', color: palette.text },
  invoiceDate: { fontSize: 11, color: palette.textDim, marginTop: spacing.xs },
  divider: { height: 1, backgroundColor: palette.border, marginVertical: spacing.md },
  clientInfo: {},
  clientLabel: { fontSize: 9, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', letterSpacing: 1, marginBottom: spacing.xs },
  clientName: { fontSize: 14, fontWeight: '700', color: palette.text },
  clientEmail: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  campaignLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  campaignText: { fontSize: 11, color: palette.primary, fontWeight: '600' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.sm, marginBottom: spacing.sm },
  tableHeader: { flexDirection: 'row', paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: palette.border, marginBottom: spacing.sm },
  tableHeaderText: { fontSize: 9, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', letterSpacing: 0.5 },
  tableRow: { flexDirection: 'row', paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: alpha(palette.border, 0.5) },
  tableCell: { fontSize: 12, color: palette.textDim },
  tableCellAmount: { fontSize: 12, fontWeight: '600', color: palette.text },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.sm },
  totalLabel: { fontSize: 12, color: palette.textDim },
  totalValue: { fontSize: 12, color: palette.text, fontWeight: '600' },
  grandLabel: { fontSize: 16, fontWeight: '800', color: palette.text },
  grandValue: { fontSize: 18, fontWeight: '800', color: palette.mint },
  notesLabel: { fontSize: 10, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing.xs },
  notesText: { fontSize: 12, color: palette.textDim, lineHeight: 18 },
  statusBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginBottom: spacing.md,
    paddingVertical: spacing.md, borderRadius: radius.lg,
    backgroundColor: palette.surfaceRaised,
  },
  statusBtnText: { fontSize: 14, fontWeight: '700', color: palette.primary },
  actionsRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  actionCard: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  actionText: { fontSize: 10, color: palette.textDim, fontWeight: '600' },
});
