import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { showToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';

function InvoiceCreateScreenContent() {
  const router = useRouter();
  const { toUserId, campaignId } = useLocalSearchParams<{ toUserId?: string; campaignId?: string }>();
  const [items, setItems] = useState([
    { description: '', qty: 1, rate: 0 },
  ]);
  const [recipientId, setRecipientId] = useState(toUserId ?? '');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [gst, setGst] = useState(false);
  const [sending, setSending] = useState(false);

  const subtotal = items.reduce((s, i) => s + i.qty * i.rate, 0);
  const taxRate = gst ? 18 : 0;
  const gstAmount = subtotal * taxRate / 100;
  const total = subtotal + gstAmount;

  const addItem = () => setItems([...items, { description: '', qty: 1, rate: 0 }]);
  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx));

  const handleSend = async () => {
    if (!recipientId.trim()) {
      showToast('error', 'Missing', 'Recipient user ID is required');
      return;
    }
    if (items.length === 0 || items.every(i => !i.description.trim())) {
      showToast('error', 'Missing', 'Add at least one line item');
      return;
    }

    setSending(true);
    try {
      await api.createInvoice({
        toUserId: recipientId.trim(),
        campaignId: campaignId || undefined,
        lineItems: items.filter(i => i.description.trim()).map(i => ({
          description: i.description,
          qty: i.qty,
          rate: i.rate,
        })),
        taxRate: taxRate || undefined,
        dueDate: dueDate || undefined,
        notes: notes || undefined,
      });
      showToast('success', 'Sent!', 'Invoice created successfully');
      router.back();
    } catch (err: any) {
      showToast('error', 'Failed', err.message ?? 'Could not create invoice');
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Create Invoice</ScreenTitle>
        <View style={s.backBtn} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        {/* Recipient */}
        <Text style={s.sectionTitle}>Recipient</Text>
        <View style={s.card}>
          <View style={s.inputGroup}>
            <Text style={s.inputLabel}>User ID</Text>
            <TextInput
              style={s.input}
              value={recipientId}
              onChangeText={setRecipientId}
              placeholder="Paste the user ID"
              placeholderTextColor={palette.textGhost}
              autoCapitalize="none"
            />
          </View>
          <View style={s.inputGroup}>
            <Text style={s.inputLabel}>Due Date (YYYY-MM-DD)</Text>
            <TextInput style={s.input} value={dueDate} onChangeText={setDueDate} placeholder="e.g. 2026-09-15" placeholderTextColor={palette.textGhost} />
          </View>
        </View>

        {/* Line Items */}
        <Text style={s.sectionTitle}>Line Items</Text>
        <View style={s.card}>
          {items.map((item, i) => (
            <View key={i} style={[s.lineItem, i > 0 && { borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing.md, marginTop: spacing.md }]}>
              <View style={s.lineItemTop}>
                <TextInput style={[s.input, { flex: 1 }]} value={item.description} onChangeText={v => { const n = [...items]; n[i].description = v; setItems(n); }} placeholder="Description" placeholderTextColor={palette.textGhost} />
                <PressableScale onPress={() => removeItem(i)} style={s.removeBtn} accessibilityLabel="Remove this line item">
                  <Ionicons name="trash-outline" size={14} color={palette.danger} />
                </PressableScale>
              </View>
              <View style={s.lineItemBottom}>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>Qty</Text>
                  {/* The visible "Qty" sits beside the field, not on it, so a
                      screen reader reached an unlabelled number box on an
                      invoice. Numbered, because there is one of these per
                      line item. */}
                  <TextInput style={s.inputSmall} value={String(item.qty)} onChangeText={v => { const n = [...items]; n[i].qty = parseInt(v) || 0; setItems(n); }} keyboardType="numeric" accessibilityLabel={`Quantity, line item ${i + 1}`} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>Rate (₹)</Text>
                  <TextInput style={s.inputSmall} value={String(item.rate)} onChangeText={v => { const n = [...items]; n[i].rate = parseInt(v) || 0; setItems(n); }} keyboardType="numeric" accessibilityLabel={`Rate in rupees, line item ${i + 1}`} />
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Text style={s.inputLabel}>Amount</Text>
                  <Text style={s.lineAmount}>₹{(item.qty * item.rate).toLocaleString('en-IN')}</Text>
                </View>
              </View>
            </View>
          ))}
          <PressableScale onPress={addItem} style={s.addItemBtn}>
            <Ionicons name="add-circle-outline" size={16} color={palette.primary} />
            <Text style={s.addItemText}>Add Line Item</Text>
          </PressableScale>
        </View>

        {/* GST Toggle */}
        <View style={s.card}>
          <PressableScale onPress={() => setGst(!gst)} style={s.gstToggle}>
            <View>
              <Text style={s.gstLabel}>Apply 18% GST</Text>
            </View>
            <View style={[s.toggle, gst && s.toggleActive]}>
              <View style={[s.toggleDot, gst && s.toggleDotActive]} />
            </View>
          </PressableScale>
        </View>

        {/* Totals */}
        <View style={s.card}>
          <View style={s.totalRow}>
            <Text style={s.totalLabel}>Subtotal</Text>
            <Text style={s.totalValue}>₹{subtotal.toLocaleString('en-IN')}</Text>
          </View>
          {!!gst && (
            <View style={s.totalRow}>
              <Text style={s.totalLabel}>GST (18%)</Text>
              <Text style={s.totalValue}>₹{gstAmount.toLocaleString('en-IN')}</Text>
            </View>
          )}
          <View style={[s.totalRow, { borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing.md, marginTop: spacing.sm }]}>
            <Text style={s.grandTotalLabel}>Total</Text>
            <Text style={s.grandTotalValue}>₹{total.toLocaleString('en-IN')}</Text>
          </View>
        </View>

        {/* Notes */}
        <Text style={s.sectionTitle}>Notes</Text>
        <View style={s.card}>
          <TextInput style={[s.input, { minHeight: 60, textAlignVertical: 'top' }]} value={notes} onChangeText={setNotes} multiline placeholder="Payment terms, instructions…" placeholderTextColor={palette.textGhost} />
        </View>
      </ScrollView>

      {/* Bottom Actions */}
      <View style={s.bottomBar}>
        <PressableScale onPress={() => router.back()} style={s.draftBtn}>
          <Text style={s.draftBtnText}>Cancel</Text>
        </PressableScale>
        <PressableScale onPress={handleSend} disabled={sending} style={{ flex: 2, borderRadius: radius.lg, overflow: 'hidden', opacity: sending ? 0.6 : 1 }} accessibilityLabel="Send this invoice">
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.sendBtnGrad}>
            <Ionicons name="send" size={16} color={palette.onPrimary} />
            <Text style={s.sendBtnText}>{sending ? 'Sending…' : 'Send Invoice'}</Text>
          </LinearGradient>
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  inputGroup: { marginBottom: spacing.md },
  inputLabel: { fontSize: 10, fontWeight: '600', color: palette.textDim, marginBottom: spacing.xs, textTransform: 'uppercase', letterSpacing: 0.5 },
  input: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 10, fontSize: 14, color: palette.text, borderWidth: 1, borderColor: palette.border },
  inputSmall: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, fontSize: 13, color: palette.text, borderWidth: 1, borderColor: palette.border },
  lineItem: {},
  lineItemTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lineItemBottom: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.sm },
  lineAmount: { fontSize: 14, fontWeight: '700', color: palette.mint, paddingVertical: spacing.sm },
  removeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: alpha(palette.danger, 0.1), alignItems: 'center', justifyContent: 'center' },
  addItemBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.md, paddingVertical: spacing.sm },
  addItemText: { fontSize: 13, color: palette.primary, fontWeight: '600' },
  gstToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  gstLabel: { fontSize: 14, fontWeight: '600', color: palette.text },
  toggle: { width: 44, height: 24, borderRadius: 12, backgroundColor: palette.surfaceHigh, justifyContent: 'center', paddingHorizontal: 2 },
  toggleActive: { backgroundColor: palette.primary },
  toggleDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: palette.textDim },
  toggleDotActive: { backgroundColor: '#fff', alignSelf: 'flex-end' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.sm },
  totalLabel: { fontSize: 13, color: palette.textDim },
  totalValue: { fontSize: 13, color: palette.text, fontWeight: '600' },
  grandTotalLabel: { fontSize: 16, fontWeight: '800', color: palette.text },
  grandTotalValue: { fontSize: 18, fontWeight: '800', color: palette.mint },
  bottomBar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.bg },
  draftBtn: { flex: 1, paddingVertical: 14, borderRadius: radius.lg, backgroundColor: palette.surfaceRaised, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  draftBtnText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  sendBtnGrad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: radius.lg },
  sendBtnText: { fontSize: 14, fontWeight: '700', color: palette.onPrimary },
});

export default function InvoiceCreateScreen() {
  return <InvoiceCreateScreenContent />;
}
