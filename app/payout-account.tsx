import React, { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

import { alpha, gradients, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { showToast } from '@/components/Toast';

/**
 * Where a creator gets paid.
 *
 * Cashfree has no hosted onboarding page — the Stripe flow redirected out to
 * one and back, and that does not exist here. The details are entered in the
 * app and registered as a beneficiary; only the provider's beneficiary id is
 * kept, never the account number.
 *
 * Either a bank account with IFSC, or a UPI id. The server validates both
 * again — this is the convenience check, not the authority.
 */
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const VPA_RE = /^[\w.-]+@[\w.-]+$/;

export default function PayoutAccountScreen() {
  const router = useRouter();
  const [method, setMethod] = useState<'bank' | 'upi'>('upi');
  const [phone, setPhone] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [vpa, setVpa] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const phoneOk = /^\d{10}$/.test(phone.replace(/\D/g, ''));
  const bankOk = bankAccount.trim().length >= 6 && IFSC_RE.test(ifsc.trim().toUpperCase());
  const upiOk = VPA_RE.test(vpa.trim());
  const valid = phoneOk && (method === 'bank' ? bankOk : upiOk);

  const submit = async () => {
    if (!valid || saving) return;
    setError(null);
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await api.registerPayoutAccount({
        phone: phone.replace(/\D/g, ''),
        ...(method === 'bank'
          ? { bankAccount: bankAccount.trim(), ifsc: ifsc.trim().toUpperCase() }
          : { vpa: vpa.trim() }),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Payout account saved', 'You can withdraw now.');
      router.back();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(err instanceof Error ? err.message : 'Could not save that. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Payout account</Text>
        <View style={{ width: 36 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 40 }}>
          <Text style={s.blurb}>
            Where your earnings are sent. We pass these details to our payments
            provider and keep only their reference — never your account number.
          </Text>

          <View style={s.tabs}>
            {(['upi', 'bank'] as const).map((m) => (
              <TouchableOpacity
                key={m}
                onPress={() => setMethod(m)}
                style={[s.tab, method === m && s.tabActive]}>
                <Text style={[s.tabText, method === m && s.tabTextActive]}>
                  {m === 'upi' ? 'UPI' : 'Bank account'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={s.label}>Phone number</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="10-digit mobile"
            placeholderTextColor={palette.textGhost}
            keyboardType="number-pad"
            maxLength={10}
            style={s.input}
          />

          {method === 'upi' ? (
            <>
              <Text style={s.label}>UPI ID</Text>
              <TextInput
                value={vpa}
                onChangeText={setVpa}
                placeholder="yourname@bank"
                placeholderTextColor={palette.textGhost}
                autoCapitalize="none"
                style={s.input}
              />
            </>
          ) : (
            <>
              <Text style={s.label}>Account number</Text>
              <TextInput
                value={bankAccount}
                onChangeText={setBankAccount}
                placeholder="Bank account number"
                placeholderTextColor={palette.textGhost}
                keyboardType="number-pad"
                style={s.input}
              />
              <Text style={s.label}>IFSC</Text>
              <TextInput
                value={ifsc}
                onChangeText={(t) => setIfsc(t.toUpperCase())}
                placeholder="HDFC0001234"
                placeholderTextColor={palette.textGhost}
                autoCapitalize="characters"
                maxLength={11}
                style={s.input}
              />
            </>
          )}

          {!!error && <Text style={s.error}>{error}</Text>}

          <TouchableOpacity onPress={submit} disabled={!valid || saving} activeOpacity={0.85} style={{ marginTop: spacing.xl }}>
            <LinearGradient
              colors={valid && !saving ? gradients.brand : [palette.surfaceRaised, palette.surfaceRaised]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={s.submit}>
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={[s.submitText, !valid && { color: palette.textDim }]}>Save payout account</Text>
              )}
            </LinearGradient>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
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
  headerTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  blurb: { fontSize: 13, color: palette.textDim, lineHeight: 19, marginBottom: spacing.lg },
  tabs: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.lg },
  tab: {
    flex: 1, paddingVertical: 10, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center',
  },
  tabActive: { backgroundColor: alpha(palette.primary, 0.14) },
  tabText: { fontSize: 13, fontWeight: '700', color: palette.textDim },
  tabTextActive: { color: palette.primary },
  label: { fontSize: 12, fontWeight: '600', color: palette.textDim, marginBottom: 6, marginTop: spacing.md },
  input: {
    backgroundColor: palette.surface, borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: 12,
    fontSize: 15, color: palette.text,
  },
  error: { fontSize: 13, color: palette.danger, marginTop: spacing.md },
  submit: { paddingVertical: 14, borderRadius: radius.lg, alignItems: 'center' },
  submitText: { fontSize: 15, fontWeight: '700', color: '#fff' },
});
