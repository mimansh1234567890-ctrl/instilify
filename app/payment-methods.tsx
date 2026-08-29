import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

const { width } = Dimensions.get('window');

function PaymentMethodsScreenContent() {
  const router = useRouter();
  const [defaultMethod, setDefaultMethod] = useState('upi_1');
  const [methods, setMethods] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newUpiId, setNewUpiId] = useState('');

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getPaymentMethods();
          setMethods(res.methods || []);
          const def = res.methods?.find((m: any) => m.isDefault);
          if (def) setDefaultMethod(def.id);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load methods', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const handleAdd = () => {
    if (!newUpiId) return;
    setMethods(prev => [
      ...prev,
      { id: 'upi_' + Date.now(), type: 'upi', icon: 'phone-portrait', label: 'Custom UPI', detail: newUpiId, verified: true, isDefault: false }
    ]);
    setShowAddModal(false);
    setNewUpiId('');
    showToast('success', 'Added', 'New payment method added');
  };

  const typeColors: Record<string, string> = { upi: '#5F259F', bank: palette.blue, paypal: '#003087', card: palette.amber };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Payment Methods</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Info Banner */}
        <View style={s.infoBanner}>
          <Ionicons name="shield-checkmark" size={16} color={palette.mint} />
          <Text style={s.infoText}>Your payment details are encrypted and stored securely. We never store full account numbers.</Text>
        </View>

        {/* Methods */}
        <Text style={s.sectionTitle}>Payout Methods</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {methods.map((m: any) => (
            <PressableScale key={m.id} onPress={() => setDefaultMethod(m.id)} style={[s.methodCard, defaultMethod === m.id && s.methodCardDefault]}>
              <View style={[s.methodIcon, { backgroundColor: alpha(typeColors[m.type], 0.12) }]}>
                <Ionicons name={m.icon as any} size={18} color={typeColors[m.type]} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={s.methodLabelRow}>
                  <Text style={s.methodLabel}>{m.label}</Text>
                  {defaultMethod === m.id && (
                    <View style={s.defaultBadge}><Text style={s.defaultText}>DEFAULT</Text></View>
                  )}
                </View>
                <Text style={s.methodDetail}>{m.detail}</Text>
                <View style={s.verifiedRow}>
                  <Ionicons name={m.verified ? 'checkmark-circle' : 'alert-circle'} size={12} color={m.verified ? palette.mint : palette.amber} />
                  <Text style={[s.verifiedText, { color: m.verified ? palette.mint : palette.amber }]}>{m.verified ? 'Verified' : 'Pending verification'}</Text>
                </View>
              </View>
              <View style={s.radioOuter}>
                {defaultMethod === m.id && <View style={s.radioInner} />}
              </View>
            </PressableScale>
          ))}

          {/* Add New */}
          <PressableScale onPress={() => setShowAddModal(true)} style={s.addCard}>
            <Ionicons name="add-circle-outline" size={22} color={palette.primary} />
            <Text style={s.addText}>Add Payment Method</Text>
          </PressableScale>
        </View>

        {/* Supported */}
        <Text style={s.sectionTitle}>Supported Methods</Text>
        <View style={s.supportedGrid}>
          {[
            { name: 'UPI', icon: 'phone-portrait', desc: 'Instant · Free' },
            { name: 'Bank Transfer', icon: 'business', desc: '1-3 days · Free' },
            { name: 'PayPal', icon: 'logo-paypal', desc: 'Instant · 2% fee' },
            { name: 'Wise', icon: 'globe', desc: '1 day · 0.5% fee' },
          ].map((s2, i) => (
            <View key={i} style={s.supportedCard}>
              <Ionicons name={s2.icon as any} size={20} color={palette.textDim} />
              <Text style={s.supportedName}>{s2.name}</Text>
              <Text style={s.supportedDesc}>{s2.desc}</Text>
            </View>
          ))}
        </View>

        {/* Security Note */}
        <View style={s.securityNote}>
          <Ionicons name="lock-closed" size={14} color={palette.textGhost} />
          <Text style={s.securityText}>Protected by 256-bit AES encryption · PCI DSS Level 1 compliant · RBI regulated</Text>
        </View>
      </ScrollView>

      {/* Add Method Modal */}
      <Modal visible={showAddModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Add Payment Method</Text>
              <PressableScale onPress={() => setShowAddModal(false)}><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
            </View>
            <View style={s.inputContainer}>
              <Text style={s.inputLabel}>UPI ID</Text>
              <TextInput
                style={s.input}
                placeholder="e.g. name@bank"
                placeholderTextColor={palette.textGhost}
                value={newUpiId}
                onChangeText={setNewUpiId}
                autoCapitalize="none"
              />
            </View>
            <PressableScale style={s.applyFilterBtn} onPress={handleAdd}>
              <Text style={s.applyFilterText}>Add Method</Text>
            </PressableScale>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md, borderRadius: radius.lg, backgroundColor: alpha(palette.mint, 0.06), borderWidth: 1, borderColor: alpha(palette.mint, 0.15) },
  infoText: { flex: 1, fontSize: 11, color: palette.textDim, lineHeight: 16 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  methodCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  methodCardDefault: { borderColor: alpha(palette.primary, 0.3), backgroundColor: alpha(palette.primary, 0.04) },
  methodIcon: { width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  methodLabelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  methodLabel: { fontSize: 14, fontWeight: '700', color: palette.text },
  defaultBadge: { backgroundColor: alpha(palette.primary, 0.12), paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill },
  defaultText: { fontSize: 7, fontWeight: '800', color: palette.primary, letterSpacing: 0.5 },
  methodDetail: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  verifiedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  verifiedText: { fontSize: 10, fontWeight: '600' },
  radioOuter: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.primary },
  addCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, borderStyle: 'dashed' },
  addText: { fontSize: 13, color: palette.primary, fontWeight: '600' },
  supportedGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  supportedCard: { width: (width - spacing.lg * 2 - spacing.sm) / 2, alignItems: 'center', paddingVertical: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, gap: spacing.xs },
  supportedName: { fontSize: 12, fontWeight: '600', color: palette.text },
  supportedDesc: { fontSize: 9, color: palette.textDim },
  securityNote: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginTop: spacing.xl, paddingVertical: spacing.md, justifyContent: 'center' },
  securityText: { fontSize: 10, color: palette.textGhost, textAlign: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: palette.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  modalTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  inputContainer: { marginBottom: spacing.lg },
  inputLabel: { fontSize: 13, fontWeight: '600', color: palette.textDim, marginBottom: spacing.xs },
  input: { backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, padding: spacing.md, color: palette.text, fontSize: 14 },
  applyFilterBtn: { backgroundColor: palette.primary, padding: spacing.md, borderRadius: radius.md, alignItems: 'center' },
  applyFilterText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
});

export default function PaymentMethodsScreen() {
  return (
          <PaymentMethodsScreenContent />
  );
}
