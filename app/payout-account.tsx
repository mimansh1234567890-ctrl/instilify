import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

import { PressableScale } from '@/components/motion';
import { alpha, gradients, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { StepUpPrompt } from '@/components/StepUpPrompt';
import { messageFor, withStepUp, type StepUpInput } from '@/lib/stepUp';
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
  const [prompt, setPrompt] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  /** Which factor to ask for comes from the account's real state. */
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);

  useEffect(() => {
    // Which factor is acceptable is the server's policy; the screen asks for
    // the right one rather than offering an option that will be refused.
    api
      .twoFactorStatus()
      .then((status) => setTwoFactorEnabled(status.enabled))
      .catch(() => undefined);
  }, []);
  const [error, setError] = useState<string | null>(null);

  const phoneOk = /^\d{10}$/.test(phone.replace(/\D/g, ''));
  const bankOk = bankAccount.trim().length >= 6 && IFSC_RE.test(ifsc.trim().toUpperCase());
  const upiOk = VPA_RE.test(vpa.trim());
  const valid = phoneOk && (method === 'bank' ? bankOk : upiOk);

  /**
   * Details are validated first, then confirmed, then sent.
   *
   * The confirmation is not decoration: this is the one request that changes
   * where a creator's money arrives, and an access token lives fifteen minutes
   * and cannot be revoked inside that window. Asking before the request means a
   * stolen session is not enough on its own.
   */
  const submit = () => {
    if (!valid || saving) return;
    setError(null);
    setPromptError(null);
    setPrompt(true);
  };

  const confirmAndSave = async (input: StepUpInput) => {
    if (saving) return;
    setSaving(true);
    setPromptError(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      // The proof is obtained and spent inside this call. Nothing keeps it: it
      // is single-use server-side, so holding one could only widen the window
      // in which a captured proof is worth something.
      await withStepUp('CHANGE_PAYOUT_ACCOUNT', input, (stepUpToken) =>
        api.registerPayoutAccount({
          phone: phone.replace(/\D/g, ''),
          ...(method === 'bank'
            ? { bankAccount: bankAccount.trim(), ifsc: ifsc.trim().toUpperCase() }
            : { vpa: vpa.trim() }),
          stepUpToken,
        }),
      );
      // Only now, after the server confirmed it.
      setPrompt(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Payout account saved', 'You can withdraw now.');
      router.back();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // Stays open so the person can retry the factor without retyping their
      // bank details, and the existing destination is untouched.
      setPromptError(messageFor(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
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
              <PressableScale
                key={m}
                onPress={() => setMethod(m)}
                style={[s.tab, method === m && s.tabActive]}>
                <Text style={[s.tabText, method === m && s.tabTextActive]}>
                  {m === 'upi' ? 'UPI' : 'Bank account'}
                </Text>
              </PressableScale>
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

          <PressableScale onPress={submit} disabled={!valid || saving} style={{ marginTop: spacing.xl }}>
            <LinearGradient
              colors={valid && !saving ? gradients.brand : [palette.surfaceRaised, palette.surfaceRaised]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={s.submit}>
              {saving ? (
                <ActivityIndicator size="small" color={palette.onPrimary} />
              ) : (
                <Text style={[s.submitText, !valid && { color: palette.textDim }]}>Save payout account</Text>
              )}
            </LinearGradient>
          </PressableScale>
        </ScrollView>
      </KeyboardAvoidingView>

      {prompt ? (
        <StepUpPrompt
          visible
          action="CHANGE_PAYOUT_ACCOUNT"
          twoFactorEnabled={twoFactorEnabled}
          submitting={saving}
          error={promptError}
          title="Confirm it’s you"
          description="This changes where every future payout is sent. Confirm before we save it."
          confirmLabel="Confirm and save"
          onSubmit={confirmAndSave}
          onCancel={() => {
            setPrompt(false);
            setPromptError(null);
          }}
        />
      ) : null}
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
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    fontSize: 15, color: palette.text,
  },
  error: { fontSize: 13, color: palette.danger, marginTop: spacing.md },
  submit: { paddingVertical: 14, borderRadius: radius.lg, alignItems: 'center' },
  submitText: { fontSize: 15, fontWeight: '700', color: palette.onPrimary },
});
