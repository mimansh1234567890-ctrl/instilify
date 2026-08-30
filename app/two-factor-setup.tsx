import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';

/**
 * Turning on two-factor authentication.
 *
 * ── What this screen refuses to do ─────────────────────────────────────
 *
 * Say the factor is on before the server says so. Enrolment writes an encrypted
 * secret but leaves the factor *off* until a code proves the user actually
 * scanned it — so a success state here, before verification, would tell someone
 * their account is protected when their authenticator holds nothing.
 *
 * ── The secret ─────────────────────────────────────────────────────────
 *
 * It exists in component state for the length of this flow and nowhere else.
 * It is never written to storage, never logged, and never sent anywhere; the
 * server returns it exactly once and cannot produce it again. Leaving the
 * screen drops it, which is why the copy says to finish in one sitting.
 */
type Stage = 'idle' | 'starting' | 'setup' | 'verifying' | 'done';

export default function TwoFactorSetupScreen() {
  const router = useRouter();

  const [stage, setStage] = useState<Stage>('idle');
  const [secret, setSecret] = useState<string | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  /**
   * Drops the secret when the screen goes away.
   *
   * Nothing else needs it once enrolment finishes, and holding it in memory
   * after that is a liability with no upside.
   */
  useEffect(() => {
    return () => {
      setSecret(null);
      setUri(null);
    };
  }, []);

  const begin = useCallback(async () => {
    // Guarded rather than merely disabled: a second tap mid-request would start
    // a second enrolment and invalidate the secret the user just scanned.
    if (stage === 'starting' || stage === 'verifying') return;

    setStage('starting');
    setError(null);
    try {
      const setup = await api.beginTwoFactorEnrolment();
      setSecret(setup.secret);
      setUri(setup.uri);
      setStage('setup');
    } catch (err: any) {
      setStage('idle');
      const message = String(err?.message ?? '').toLowerCase();
      setError(
        message.includes('already enabled')
          ? 'Two-factor authentication is already on for this account.'
          : 'Could not start setup. Please try again.',
      );
    }
  }, [stage]);

  const verify = useCallback(async () => {
    if (stage === 'verifying' || !/^\d{6}$/.test(code)) return;

    setStage('verifying');
    setError(null);
    try {
      const result = await api.confirmTwoFactorEnrolment(code);
      // Only now is the factor actually on, and only now may this say so.
      setRecoveryCodes(result.recoveryCodes);
      setSecret(null);
      setUri(null);
      setStage('done');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err: any) {
      setStage('setup');
      setCode('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const message = String(err?.message ?? '').toLowerCase();
      setError(
        message.includes('too many')
          ? 'Too many incorrect codes. Wait a few minutes and try again.'
          : 'That code was not accepted. Check your authenticator app and try the current code.',
      );
    }
  }, [code, stage]);

  const copySecret = useCallback(async () => {
    if (!secret) return;
    await Clipboard.setStringAsync(secret);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [secret]);

  const copyRecoveryCodes = useCallback(async () => {
    if (!recoveryCodes) return;
    await Clipboard.setStringAsync(recoveryCodes.join('\n'));
    showToast('success', 'Copied', 'Save them somewhere only you can reach.');
  }, [recoveryCodes]);

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </Pressable>
        <ScreenTitle style={s.headerTitle}>
          Two-factor authentication
        </ScreenTitle>
        <View style={{ width: 24 }} />
      </View>

      <KeyboardAvoidingView
        style={s.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {stage === 'idle' || stage === 'starting' ? (
            <>
              <View style={s.badge}>
                <Ionicons name="shield-checkmark-outline" size={28} color={palette.blue} />
              </View>
              <Text style={s.title}>Add a second step to signing in</Text>
              <Text style={s.copy}>
                After this, signing in asks for a code from an authenticator app on your phone.
                Someone who learns your password still cannot get in.
              </Text>
              <Text style={s.copy}>
                You will need an authenticator app such as Google Authenticator, 1Password or Authy.
                Set this up in one sitting — the setup key is shown once and cannot be shown again.
              </Text>

              {error ? (
                <Text style={s.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
                  {error}
                </Text>
              ) : null}

              <Pressable
                style={[s.button, stage === 'starting' && s.buttonBusy]}
                onPress={begin}
                disabled={stage === 'starting'}
                accessibilityRole="button"
                accessibilityState={{ busy: stage === 'starting' }}
                accessibilityLabel="Begin two-factor setup"
              >
                {stage === 'starting' ? (
                  <View style={s.row}>
                    <ActivityIndicator size="small" color="#fff" />
                    {/* The operation actually running, not a percentage. */}
                    <Text style={s.buttonText}>Generating setup…</Text>
                  </View>
                ) : (
                  <Text style={s.buttonText}>Begin setup</Text>
                )}
              </Pressable>
            </>
          ) : null}

          {stage === 'setup' || stage === 'verifying' ? (
            <>
              <Text style={s.title}>Add Instilify to your authenticator</Text>
              <Text style={s.copy}>
                Enter this setup key in your authenticator app, then type the 6-digit code it shows.
              </Text>

              {secret ? (
                <Pressable
                  style={s.secretBox}
                  onPress={copySecret}
                  accessibilityRole="button"
                  accessibilityLabel={`Setup key ${secret}. Tap to copy.`}
                >
                  <Text selectable style={s.secret}>
                    {secret}
                  </Text>
                  <View style={s.row}>
                    <Ionicons
                      name={copied ? 'checkmark' : 'copy-outline'}
                      size={16}
                      color={palette.blue}
                    />
                    <Text style={s.copyHint}>{copied ? 'Copied' : 'Tap to copy'}</Text>
                  </View>
                </Pressable>
              ) : null}

              <TextInput
                style={s.codeInput}
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                placeholderTextColor={palette.textMuted}
                keyboardType="number-pad"
                maxLength={6}
                autoFocus
                editable={stage !== 'verifying'}
                accessibilityLabel="Six digit code from your authenticator app"
                returnKeyType="go"
                onSubmitEditing={verify}
              />

              {error ? (
                <Text style={s.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
                  {error}
                </Text>
              ) : null}

              <Pressable
                style={[
                  s.button,
                  (!/^\d{6}$/.test(code) || stage === 'verifying') && s.buttonBusy,
                ]}
                onPress={verify}
                disabled={!/^\d{6}$/.test(code) || stage === 'verifying'}
                accessibilityRole="button"
                accessibilityState={{ busy: stage === 'verifying' }}
                accessibilityLabel="Verify code and turn on two-factor authentication"
              >
                {stage === 'verifying' ? (
                  <View style={s.row}>
                    <ActivityIndicator size="small" color="#fff" />
                    <Text style={s.buttonText}>Verifying…</Text>
                  </View>
                ) : (
                  <Text style={s.buttonText}>Verify and turn on</Text>
                )}
              </Pressable>

              <Text style={s.note}>
                Two-factor is not on yet. It turns on only once this code is accepted.
              </Text>
            </>
          ) : null}

          {stage === 'done' && recoveryCodes ? (
            <>
              <View style={[s.badge, s.badgeDone]}>
                <Ionicons name="checkmark" size={28} color={palette.mint} />
              </View>
              <Text style={s.title}>Two-factor is on</Text>
              <Text style={s.copy}>
                Save these recovery codes now. If you lose your phone, they are the only way back
                into your account — and they are shown once. We keep only a hash, so we cannot show
                them to you again.
              </Text>

              <View style={s.codeGrid}>
                {recoveryCodes.map((c) => (
                  <Text key={c} selectable style={s.recoveryCode}>
                    {c}
                  </Text>
                ))}
              </View>
              {/* Derived from what the server returned, never a stored count. */}
              <Text style={s.note}>{recoveryCodes.length} codes. Each works once.</Text>

              <Pressable
                style={s.secondary}
                onPress={copyRecoveryCodes}
                accessibilityRole="button"
                accessibilityLabel="Copy all recovery codes"
              >
                <Ionicons name="copy-outline" size={16} color={palette.blue} />
                <Text style={s.secondaryText}>Copy all codes</Text>
              </Pressable>

              <Pressable
                style={s.button}
                onPress={() => {
                  setRecoveryCodes(null);
                  router.back();
                }}
                accessibilityRole="button"
                accessibilityLabel="I have saved my recovery codes"
              >
                <Text style={s.buttonText}>I’ve saved them</Text>
              </Pressable>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerTitle: { fontSize: 16, fontWeight: '600', color: palette.text },
  body: { padding: spacing.lg, alignItems: 'center', paddingBottom: spacing.xxl },
  badge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: alpha(palette.blue, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  badgeDone: { backgroundColor: alpha(palette.mint, 0.12) },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: palette.text,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  copy: {
    fontSize: 14,
    lineHeight: 21,
    color: palette.textMuted,
    textAlign: 'center',
    marginBottom: spacing.md,
    maxWidth: 340,
  },
  secretBox: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  secret: {
    fontSize: 16,
    letterSpacing: 2,
    color: palette.text,
    fontWeight: '600',
    textAlign: 'center',
  },
  copyHint: { fontSize: 12, color: palette.blue },
  codeInput: {
    width: '100%',
    maxWidth: 260,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised,
    paddingVertical: 14,
    textAlign: 'center',
    letterSpacing: 8,
    fontSize: 24,
    fontWeight: '600',
    color: palette.text,
  },
  error: {
    color: palette.danger,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.md,
    maxWidth: 340,
  },
  button: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: palette.brand,
    borderRadius: radius.md,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  buttonBusy: { opacity: 0.6 },
  buttonText: { color: palette.onPrimary, fontSize: 15, fontWeight: '600' },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.md,
  },
  secondaryText: { color: palette.blue, fontSize: 14, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  codeGrid: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.md,
    gap: 6,
  },
  recoveryCode: {
    fontSize: 15,
    letterSpacing: 1,
    color: palette.text,
    textAlign: 'center',
    fontWeight: '500',
  },
  note: {
    fontSize: 12,
    color: palette.textMuted,
    textAlign: 'center',
    marginTop: spacing.md,
    maxWidth: 340,
  },
});
