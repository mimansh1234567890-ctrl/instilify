import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';

const { width } = Dimensions.get('window');

function PaymentMethodsScreenContent() {
  const router = useRouter();
  const [methods, setMethods] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState('');

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getPaymentMethods();
          setMethods(res.methods || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load methods', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );



  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Payment Methods" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Info Banner */}
        <View style={s.infoBanner}>
          <Ionicons name="shield-checkmark" size={16} color={palette.mint} />
          <Text style={s.infoText}>Instilify never sees your bank or UPI details. They go to our payment provider, and we keep only its reference.</Text>
        </View>

        {/* Methods */}
        <Text style={s.sectionTitle}>Payout Methods</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {/*
            * This card was written for a shape the server has never sent.
            *
            * `/wallet/payment-methods` answers with `reference`,
            * `verifiedWithProvider` and `connectedAt`. The card read `m.type`,
            * `m.icon`, `m.id`, `m.label`, `m.detail` and `m.verified` — none of
            * which exist — and `alpha(typeColors[m.type], 0.12)` throws outright on
            * undefined, so the screen would have crashed for any creator with a
            * payout account connected. It never has, because no demo account has
            * one and an empty list never enters the map.
            *
            * There is also nothing to choose between: a wallet holds one payout
            * destination, so the default-selector and its radio are gone.
            */}
          {methods.map((m: any) => (
            <View key={m.reference} style={s.methodCard}>
              <View style={[s.methodIcon, { backgroundColor: alpha(palette.primary, 0.12) }]}>
                <Ionicons name="business-outline" size={18} color={palette.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.methodLabel}>Payout destination</Text>
                <Text style={s.methodDetail}>
                  Held by our payment provider{m.connectedAt
                    ? ` · connected ${new Date(m.connectedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
                    : ''}
                </Text>
                <View style={s.verifiedRow}>
                  <Ionicons
                    name={m.verifiedWithProvider ? 'checkmark-circle' : 'alert-circle'}
                    size={12}
                    color={m.verifiedWithProvider ? palette.mint : palette.amber}
                  />
                  <Text style={[s.verifiedText, { color: m.verifiedWithProvider ? palette.mint : palette.amber }]}>
                    {m.verifiedWithProvider ? 'Ready to receive payouts' : 'Waiting on the provider'}
                  </Text>
                </View>
              </View>
            </View>
          ))}

          {/*
            * This opened a modal that took a UPI ID, pushed a record with
            * `id: 'upi_' + Date.now()` and `verified: true` into local state, and
            * said "New payment method added". Nothing was stored, nothing was
            * verified, and it was gone on the next load — while teaching a creator
            * that their payout destination was set.
            *
            * It also went around the real thing. Changing where money lands is
            * guarded by step-up authentication (CHANGE_PAYOUT_ACCOUNT) on
            * /payout-account, and the server says as much in the note it returns
            * with this list: the details live with the payment provider, not here.
            */}
          <PressableScale onPress={() => router.push('/payout-account')} style={s.addCard} accessibilityLabel="Add a payout account">
            <Ionicons name="add-circle-outline" size={22} color={palette.primary} />
            <Text style={s.addText}>
              {methods.length ? 'Change payout destination' : 'Set up a payout destination'}
            </Text>
          </PressableScale>
          {!!note && <Text style={s.noteText}>{note}</Text>}
        </View>

        {/* Supported */}
        <Text style={s.sectionTitle}>Supported Methods</Text>
        <View style={s.supportedGrid}>
          {/*
            * PayPal at "2% fee" and Wise at "0.5% fee" were on this list, and the
            * product has neither. `PayoutAccountDto` accepts a UPI VPA or an Indian
            * account number with an IFSC, and /payout-account offers exactly those
            * two. The fees and timings were invented alongside them.
            *
            * Nothing here claims a speed or a price now, because nothing in the
            * codebase sets either — the rail and its charges belong to the payment
            * provider, and this screen has never been told which.
            */}
          {[
            { name: 'UPI', icon: 'phone-portrait', desc: 'Paid to your UPI ID' },
            { name: 'Bank transfer', icon: 'business', desc: 'Paid to an Indian bank account' },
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
          {/*
            * This read "256-bit AES encryption · PCI DSS Level 1 compliant · RBI
            * regulated". Two of those are certifications a licensed entity holds,
            * and nothing in this repository backs either claim for Instilify.
            *
            * What is true is checkable: no column in the schema stores a bank
            * account, an IFSC or a VPA. `registerPayoutAccount` hands them to the
            * provider and keeps only the beneficiary id it gets back, and changing
            * that destination needs step-up authentication.
            */}
          <Text style={s.securityText}>
            Instilify never stores your bank or UPI details — they go straight to our payment
            provider, and changing where money lands asks you to confirm it is you.
          </Text>
        </View>
      </ScrollView>

      {/* Add Method Modal */}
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
  noteText: { color: palette.textDim, fontSize: 12, lineHeight: 18, paddingHorizontal: spacing.xs, paddingTop: spacing.sm },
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
