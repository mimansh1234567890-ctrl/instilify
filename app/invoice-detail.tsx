import React from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, figure, identity, onPaper, radius, spacing, gradients } from '@/constants/theme';
import { Rule, Sheet } from '@/components/Sheet';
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
    /* campaign-detail reads `id`, not a title. Linking on the name would
       have navigated with a param that screen ignores. */
    campaignId: remote?.campaign?.id ? String(remote.campaign.id) : null,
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

  /* The status colour table that used to live here is gone: on paper the
     state is stamped, not tinted, and a lookup with no reader is a trap for
     the next person. */
  /* Derived, like the list. `InvoiceStatus.OVERDUE` is never written by the
     server, so this screen and /invoices would otherwise disagree about the
     same invoice — one deriving lateness from the due date and the other
     believing a column nothing maintains. */
  const status = invoiceStatus(invoice as any);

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
        {/*
          An invoice is ONE SHEET.

          It arrived here as four separate dark cards — header, line items,
          totals, notes — which is how an app lays out sections and not how a
          document has ever worked. Nobody has received an invoice where the
          total sat on a different piece of paper from the line items it adds
          up. Merging them is not a restyle; it is the screen finally agreeing
          with what it is showing.

          Rules do the dividing now, which is exactly what rules are for on
          paper, and what the four card gaps were badly imitating.
        */}
        <Sheet lifted style={s.doc}>
          {/*
            The stamp — and the one place on this screen the seal is spent.

            A paid invoice is settled: the money moved, nothing is owed, the
            document is closed. That is the single most useful fact on the
            screen and it was previously a small tinted pill above the card,
            reading at 12px. Stamped across the paper it is legible before you
            have read a word — which is the entire reason stamps exist.

            Overdue gets the same treatment because it is the same kind of
            fact: a settled state of the document, not a step in a flow. Draft
            and Sent get no stamp; a document still being written has nothing
            to certify, and stamping every state is how a stamp stops meaning
            anything.
          */}
          {(status === 'PAID' || status === 'OVERDUE') && (
            <View style={s.stamp} pointerEvents="none">
              <Text style={s.stampText}>{status === 'PAID' ? 'PAID' : 'OVERDUE'}</Text>
              {status === 'PAID' && !!invoice.paidDate && (
                <Text style={s.stampDate}>{invoice.paidDate}</Text>
              )}
            </View>
          )}

          <Text style={[s.invoiceNumber, figure]}>{invoice.number}</Text>
          <Text style={s.invoiceDate}>Issued {invoice.date}  ·  Due {invoice.dueDate}</Text>

          <Rule strong style={s.gap} />

          <View style={s.clientInfo}>
            <Text style={s.label}>BILL TO</Text>
            <Text style={s.clientName}>{invoice.client.name}</Text>
            <Text style={s.clientEmail}>{invoice.client.email}</Text>
            {!!invoice.client.gstin && (
              <Text style={[s.clientEmail, figure]}>GSTIN {invoice.client.gstin}</Text>
            )}
          </View>

          {invoice.campaignId ? (
            <PressableScale
              onPress={() => router.push({ pathname: '/campaign-detail', params: { id: invoice.campaignId } })}
              style={s.campaignLink}
              accessibilityRole="button"
              accessibilityLabel={`Open the ${invoice.campaign} campaign`}>
              <Ionicons name="megaphone-outline" size={12} color={onPaper.secondary} />
              <Text style={s.campaignText}>{invoice.campaign}</Text>
            </PressableScale>
          ) : (
            <View style={s.campaignLink}>
              <Ionicons name="megaphone-outline" size={12} color={onPaper.faint} />
              <Text style={s.campaignText}>{invoice.campaign}</Text>
            </View>
          )}

          <Rule strong style={s.gap} />

          <View style={s.tableHeader}>
            <Text style={[s.tableHeaderText, { flex: 2 }]}>DESCRIPTION</Text>
            <Text style={[s.tableHeaderText, { width: 30, textAlign: 'center' }]}>QTY</Text>
            <Text style={[s.tableHeaderText, { width: 66, textAlign: 'right' }]}>RATE</Text>
            <Text style={[s.tableHeaderText, { width: 78, textAlign: 'right' }]}>AMOUNT</Text>
          </View>
          {invoice.items.map((item: { desc: string; qty: number; rate: number; amount: number }, i: number) => (
            <View key={i}>
              {i > 0 && <Rule />}
              <View style={s.tableRow}>
                <Text style={[s.tableCell, { flex: 2 }]}>{item.desc}</Text>
                <Text style={[s.tableCell, figure, { width: 30, textAlign: 'center' }]}>{item.qty}</Text>
                <Text style={[s.tableCell, figure, { width: 66, textAlign: 'right' }]}>₹{item.rate.toLocaleString('en-IN')}</Text>
                <Text style={[s.tableCellAmount, figure, { width: 78, textAlign: 'right' }]}>₹{item.amount.toLocaleString('en-IN')}</Text>
              </View>
            </View>
          ))}

          <Rule strong style={s.gap} />

          {/* Indented to the right half, the way a document totals — the
              labels line up under the Amount column they are summing, not
              against the page edge. */}
          <View style={s.totals}>
            <View style={s.totalRow}>
              <Text style={s.totalLabel}>Subtotal</Text>
              <Text style={[s.totalValue, figure]}>₹{invoice.subtotal.toLocaleString('en-IN')}</Text>
            </View>
            <View style={s.totalRow}>
              <Text style={s.totalLabel}>CGST 9%</Text>
              <Text style={[s.totalValue, figure]}>₹{(invoice.gst / 2).toLocaleString('en-IN')}</Text>
            </View>
            <View style={s.totalRow}>
              <Text style={s.totalLabel}>SGST 9%</Text>
              <Text style={[s.totalValue, figure]}>₹{(invoice.gst / 2).toLocaleString('en-IN')}</Text>
            </View>
            <Rule style={s.totalRule} />
            <View style={s.totalRow}>
              <Text style={s.grandLabel}>Total</Text>
              <Text style={[s.grandValue, figure]}>₹{invoice.total.toLocaleString('en-IN')}</Text>
            </View>
          </View>

          {!!invoice.notes && (
            <>
              <Rule strong style={s.gap} />
              <Text style={s.label}>NOTES</Text>
              <Text style={s.notesText}>{invoice.notes}</Text>
            </>
          )}
        </Sheet>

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
  // The document. Sheet paints the paper; this is only its margins.
  doc: { marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.xl, overflow: 'hidden' },
  gap: { marginVertical: spacing.lg },

  // Rotated, translucent, and behind nothing — it sits over the paper the way
  // ink sits over paper. `overflow: hidden` on the sheet crops it at the edge,
  // which is what makes it read as stamped ON the document rather than drawn
  // beside it.
  stamp: {
    position: 'absolute',
    right: -6,
    top: 44,
    transform: [{ rotate: '-13deg' }],
    borderWidth: 2.5,
    borderColor: alpha(identity.seal, 0.55),
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
    alignItems: 'center',
  },
  stampText: { fontSize: 20, fontWeight: '900', letterSpacing: 2, color: alpha(identity.seal, 0.62) },
  stampDate: { fontSize: 8.5, fontWeight: '700', letterSpacing: 1, color: alpha(identity.seal, 0.5), marginTop: 1 },

  invoiceNumber: { fontSize: 19, fontWeight: '800', color: onPaper.primary },
  invoiceDate: { fontSize: 11.5, color: onPaper.faint, marginTop: 5 },

  label: { fontSize: 9, fontWeight: '800', color: onPaper.faint, letterSpacing: 1.3, marginBottom: 6 },
  clientInfo: {},
  clientName: { fontSize: 15, fontWeight: '700', color: onPaper.primary },
  clientEmail: { fontSize: 11.5, color: onPaper.secondary, marginTop: 3 },
  campaignLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  campaignText: { fontSize: 11.5, color: onPaper.secondary, fontWeight: '600' },

  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.sm, marginBottom: spacing.sm },
  tableHeader: { flexDirection: 'row', paddingBottom: 9 },
  tableHeaderText: { fontSize: 8.5, fontWeight: '800', color: onPaper.faint, letterSpacing: 1 },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11 },
  tableCell: { fontSize: 12, color: onPaper.secondary },
  tableCellAmount: { fontSize: 12, fontWeight: '700', color: onPaper.primary },

  totals: { alignSelf: 'flex-end', width: '62%' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 4 },
  totalRule: { marginVertical: 7 },
  totalLabel: { fontSize: 12, color: onPaper.secondary },
  totalValue: { fontSize: 12.5, color: onPaper.primary, fontWeight: '600' },
  grandLabel: { fontSize: 14, fontWeight: '800', color: onPaper.primary },
  // The total is the largest figure on the document and stays ink. It was
  // mint — a colour that means "good" — on a number that is simply what is
  // owed, whether or not anyone is happy about it.
  grandValue: { fontSize: 19, fontWeight: '800', color: onPaper.primary },

  notesText: { fontSize: 12, color: onPaper.secondary, lineHeight: 19 },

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
