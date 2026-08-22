import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

function InvoiceCreateScreenContent() {
  const router = useRouter();
  const [items, setItems] = useState([
    { desc: 'Instagram Reel (30-60s)', qty: 2, rate: 25000 },
    { desc: 'Instagram Story (3 frames)', qty: 5, rate: 8000 },
  ]);
  const [clientName, setClientName] = useState('Nike India');
  const [clientEmail, setClientEmail] = useState('marketing@nike.com');
  const [dueDate, setDueDate] = useState('2026-09-15');
  const [notes, setNotes] = useState('Payment terms: Net 15. Late fee: 2% per month.');
  const [gst, setGst] = useState(true);

  const subtotal = items.reduce((s, i) => s + i.qty * i.rate, 0);
  const gstAmount = gst ? subtotal * 0.18 : 0;
  const total = subtotal + gstAmount;

  const addItem = () => setItems([...items, { desc: '', qty: 1, rate: 0 }]);
  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx));

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Create Invoice</Text>
        <TouchableOpacity onPress={() => showToast('info', 'Invoice', 'Invoice action completed.')} style={s.backBtn}>
          <Ionicons name="sparkles" size={18} color={palette.amber} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        {/* AI Suggestion */}
        <TouchableOpacity onPress={() => showToast('info', 'Invoice', 'Invoice action completed.')} style={s.aiSuggestion}>
          <Ionicons name="sparkles" size={14} color={palette.amber} />
          <Text style={s.aiSuggestionText}>AI auto-filled from "Summer Fashion" campaign data</Text>

          <Ionicons name="checkmark-circle" size={14} color={palette.mint} />
        </TouchableOpacity>

        {/* Client Info */}
        <Text style={s.sectionTitle}>Client Information</Text>
        <View style={s.card}>
          <View style={s.inputGroup}>
            <Text style={s.inputLabel}>Client Name</Text>
            <TextInput style={s.input} value={clientName} onChangeText={setClientName} placeholderTextColor={palette.textGhost} />
          </View>
          <View style={s.inputGroup}>
            <Text style={s.inputLabel}>Email</Text>
            <TextInput style={s.input} value={clientEmail} onChangeText={setClientEmail} placeholderTextColor={palette.textGhost} keyboardType="email-address" />
          </View>
          <View style={s.inputGroup}>
            <Text style={s.inputLabel}>Due Date</Text>
            <TextInput style={s.input} value={dueDate} onChangeText={setDueDate} placeholderTextColor={palette.textGhost} />
          </View>
        </View>

        {/* Line Items */}
        <Text style={s.sectionTitle}>Line Items</Text>
        <View style={s.card}>
          {items.map((item, i) => (
            <View key={i} style={[s.lineItem, i > 0 && { borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing.md, marginTop: spacing.md }]}>
              <View style={s.lineItemTop}>
                <TextInput style={[s.input, { flex: 1 }]} value={item.desc} onChangeText={v => { const n = [...items]; n[i].desc = v; setItems(n); }} placeholder="Description" placeholderTextColor={palette.textGhost} />
                <TouchableOpacity onPress={() => removeItem(i)} style={s.removeBtn}>
                  <Ionicons name="trash-outline" size={14} color={palette.danger} />
                </TouchableOpacity>
              </View>
              <View style={s.lineItemBottom}>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>Qty</Text>
                  <TextInput style={s.inputSmall} value={String(item.qty)} onChangeText={v => { const n = [...items]; n[i].qty = parseInt(v) || 0; setItems(n); }} keyboardType="numeric" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.inputLabel}>Rate (₹)</Text>
                  <TextInput style={s.inputSmall} value={String(item.rate)} onChangeText={v => { const n = [...items]; n[i].rate = parseInt(v) || 0; setItems(n); }} keyboardType="numeric" />
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Text style={s.inputLabel}>Amount</Text>
                  <Text style={s.lineAmount}>₹{(item.qty * item.rate).toLocaleString('en-IN')}</Text>
                </View>
              </View>
            </View>
          ))}
          <TouchableOpacity onPress={addItem} style={s.addItemBtn}>
            <Ionicons name="add-circle-outline" size={16} color={palette.primary} />
            <Text style={s.addItemText}>Add Line Item</Text>
          </TouchableOpacity>
        </View>

        {/* GST Toggle */}
        <View style={s.card}>
          <TouchableOpacity onPress={() => setGst(!gst)} style={s.gstToggle}>
            <View>
              <Text style={s.gstLabel}>Apply 18% GST</Text>
              <Text style={s.gstHint}>GSTIN: 27AAACN0000A1Z5</Text>
            </View>
            <View style={[s.toggle, gst && s.toggleActive]}>
              <View style={[s.toggleDot, gst && s.toggleDotActive]} />
            </View>
          </TouchableOpacity>
        </View>

        {/* Totals */}
        <View style={s.card}>
          <View style={s.totalRow}>
            <Text style={s.totalLabel}>Subtotal</Text>
            <Text style={s.totalValue}>₹{subtotal.toLocaleString('en-IN')}</Text>
          </View>
          {gst && (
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
          <TextInput style={[s.input, { minHeight: 60, textAlignVertical: 'top' }]} value={notes} onChangeText={setNotes} multiline placeholderTextColor={palette.textGhost} />
        </View>
      </ScrollView>

      {/* Bottom Actions */}
      <View style={s.bottomBar}>
        <TouchableOpacity onPress={() => showToast('info', 'Invoice', 'Invoice action completed.')} style={s.draftBtn}>
          <Text style={s.draftBtnText}>Save Draft</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => showToast('info', 'Invoice', 'Invoice action completed.')} style={{ flex: 2, borderRadius: radius.lg, overflow: 'hidden' }}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.sendBtnGrad}>
            <Ionicons name="send" size={16} color="#fff" />
            <Text style={s.sendBtnText}>Send Invoice</Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  aiSuggestion: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md, borderRadius: radius.lg, backgroundColor: alpha(palette.amber, 0.08), borderWidth: 1, borderColor: alpha(palette.amber, 0.15) },
  aiSuggestionText: { flex: 1, fontSize: 11, color: palette.amber, fontWeight: '600' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  inputGroup: { marginBottom: spacing.md },
  inputLabel: { fontSize: 10, fontWeight: '600', color: palette.textDim, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 },
  input: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 10, fontSize: 14, color: palette.text, borderWidth: 1, borderColor: palette.border },
  inputSmall: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: 8, fontSize: 13, color: palette.text, borderWidth: 1, borderColor: palette.border },
  lineItem: {},
  lineItemTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lineItemBottom: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.sm },
  lineAmount: { fontSize: 14, fontWeight: '700', color: palette.mint, paddingVertical: 8 },
  removeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: alpha(palette.danger, 0.1), alignItems: 'center', justifyContent: 'center' },
  addItemBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.md, paddingVertical: spacing.sm },
  addItemText: { fontSize: 13, color: palette.primary, fontWeight: '600' },
  gstToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  gstLabel: { fontSize: 14, fontWeight: '600', color: palette.text },
  gstHint: { fontSize: 10, color: palette.textDim, marginTop: 2 },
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
  sendBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});

/**
 * Gated: this wizard saved nothing. See `lib/features.ts`.
 */

export default function InvoiceCreateScreen() {
  return (
    <FeatureGate feature="invoiceCreate">
      <InvoiceCreateScreenContent />
    </FeatureGate>
  );
}
