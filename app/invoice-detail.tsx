import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { copyText, notReady, shareText } from '@/lib/actions';

export default function InvoiceDetailScreen() {
  const router = useRouter();

  const invoice = {
    number: 'INV-2026-0047', status: 'paid' as const, date: 'Aug 1, 2026', dueDate: 'Aug 15, 2026', paidDate: 'Aug 12, 2026',
    client: { name: 'Nike India', email: 'marketing@nike.com', gstin: '27AAACN0000A1Z5' },
    items: [
      { desc: 'Instagram Reel (30-60s)', qty: 2, rate: 25000, amount: 50000 },
      { desc: 'Instagram Story (3 frames)', qty: 5, rate: 8000, amount: 40000 },
      { desc: 'Usage Rights (6 months)', qty: 1, rate: 10000, amount: 10000 },
    ],
    subtotal: 100000, gst: 18000, total: 118000,
    notes: 'Payment terms: Net 15. Late fee: 2% per month.',
    campaign: 'Summer Fashion Challenge',
  };

  const statusColors = { paid: palette.mint, pending: palette.amber, overdue: palette.danger, draft: palette.textDim };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Invoice</Text>
        <TouchableOpacity onPress={() => shareText('Check this out on Instilify')} style={s.backBtn}>
          <Ionicons name="share-outline" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Status Banner */}
        <View style={[s.statusBanner, { backgroundColor: alpha(statusColors[invoice.status], 0.08), borderColor: alpha(statusColors[invoice.status], 0.2) }]}>
          <View style={[s.statusDot, { backgroundColor: statusColors[invoice.status] }]} />
          <Text style={[s.statusText, { color: statusColors[invoice.status] }]}>Paid on {invoice.paidDate}</Text>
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
          {invoice.items.map((item, i) => (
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

        {/* Actions */}
        <View style={s.actionsRow}>
          <TouchableOpacity onPress={() => notReady('Download', 'File export lands with the documents release.')} style={s.actionCard}>
            <Ionicons name="download-outline" size={20} color={palette.primary} />
            <Text style={s.actionText}>Download PDF</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => notReady('Email')} style={s.actionCard}>
            <Ionicons name="mail-outline" size={20} color={palette.mint} />
            <Text style={s.actionText}>Resend</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => copyText('Instilify')} style={s.actionCard}>
            <Ionicons name="copy-outline" size={20} color={palette.amber} />
            <Text style={s.actionText}>Duplicate</Text>
          </TouchableOpacity>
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
  invoiceDate: { fontSize: 11, color: palette.textDim, marginTop: 4 },
  divider: { height: 1, backgroundColor: palette.border, marginVertical: spacing.md },
  clientInfo: {},
  clientLabel: { fontSize: 9, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 },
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
  notesLabel: { fontSize: 10, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  notesText: { fontSize: 12, color: palette.textDim, lineHeight: 18 },
  actionsRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  actionCard: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  actionText: { fontSize: 10, color: palette.textDim, fontWeight: '600' },
});
