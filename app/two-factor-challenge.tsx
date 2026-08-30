import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { showToast } from '@/components/Toast';
import { palette , radius, spacing} from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { ScreenTitle } from '@/components/ScreenTitle';

/**
 * The second half of signing in.
 *
 * The password already checked out, but the server issued a pending ticket
 * rather than a session — so nothing here may behave as though the user is
 * signed in. There is no session to show, no account data to load, and no
 * success state until the server hands back real tokens.
 *
 * The ticket arrives as a navigation param and is never written to storage: it
 * is not a credential the app can use for anything else, and persisting it
 * would only widen the window in which a captured one is worth something.
 */
export default function TwoFactorChallengeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { completeTwoFactor } = useAuth();
  const { pendingToken } = useLocalSearchParams<{ pendingToken: string }>();

  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [usingRecovery, setUsingRecovery] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = usingRecovery ? recoveryCode : code;
  const ready = usingRecovery ? recoveryCode.trim().length > 0 : /^\d{6}$/.test(code);

  const submit = async () => {
    // Guarded rather than merely disabled: a double tap on a slow connection
    // would otherwise spend a recovery code twice and burn one for nothing.
    if (!ready || submitting || !pendingToken) return;

    setSubmitting(true);
    setError(null);
    try {
      await completeTwoFactor(
        pendingToken,
        usingRecovery ? { recoveryCode: recoveryCode.trim() } : { code },
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Welcome back!', 'Signed in successfully');
      router.replace('/');
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const message = String(err?.message ?? '').toLowerCase();

      // The server distinguishes these; the copy has to say what to do next
      // rather than repeat that something went wrong.
      if (message.includes('expired')) {
        setError('This sign-in attempt expired. Please sign in again.');
      } else if (message.includes('too many')) {
        setError('Too many incorrect codes. Wait a few minutes, or use a recovery code.');
      } else if (usingRecovery) {
        setError('That recovery code is not valid. Each one works only once.');
      } else {
        setError('That code is not valid. Check your authenticator app and try again.');
      }
      setCode('');
      setRecoveryCode('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={s.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScreenTitle hidden>Two-factor verification</ScreenTitle>
      <ScrollView
        contentContainerStyle={[s.body, { paddingTop: insets.top + 32, paddingBottom: 48 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.badge} accessible accessibilityRole="image" accessibilityLabel="Secured">
          <Ionicons name="shield-checkmark" size={26} color={palette.blue} />
        </View>

        <Text style={s.title} accessibilityRole="header">
          Two-step verification
        </Text>
        <Text style={s.subtitle}>
          {usingRecovery
            ? 'Enter one of the recovery codes you saved when you set this up.'
            : 'Open your authenticator app and enter the current 6-digit code.'}
        </Text>

        {usingRecovery ? (
          <TextInput
            style={s.input}
            value={recoveryCode}
            onChangeText={setRecoveryCode}
            placeholder="abcde-fghij"
            placeholderTextColor={palette.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!submitting}
            accessibilityLabel="Recovery code"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
        ) : (
          <TextInput
            style={[s.input, s.codeInput]}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            placeholderTextColor={palette.textMuted}
            keyboardType="number-pad"
            // Lets the OS offer the code from the keyboard on iOS.
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={6}
            editable={!submitting}
            accessibilityLabel="Six digit authenticator code"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
        )}

        {error ? (
          <Text style={s.error} accessibilityLiveRegion="polite" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        <Pressable
          style={[s.button, (!ready || submitting) && s.buttonDisabled]}
          onPress={submit}
          disabled={!ready || submitting}
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready || submitting, busy: submitting }}
          accessibilityLabel={submitting ? 'Verifying your code' : 'Verify and sign in'}
        >
          {submitting ? (
            <View style={s.row}>
              <ActivityIndicator color="#fff" size="small" />
              {/* Names the operation actually in flight, not a fake percentage. */}
              <Text style={s.buttonText}>Verifying…</Text>
            </View>
          ) : (
            <Text style={s.buttonText}>Verify and sign in</Text>
          )}
        </Pressable>

        <Pressable
          onPress={() => {
            setUsingRecovery((v) => !v);
            setError(null);
            setCode('');
            setRecoveryCode('');
          }}
          disabled={submitting}
          accessibilityRole="button"
          hitSlop={8}
        >
          <Text style={s.link}>
            {usingRecovery ? 'Use my authenticator app instead' : 'I can’t use my authenticator app'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => router.replace('/login')}
          disabled={submitting}
          accessibilityRole="button"
          hitSlop={8}
        >
          <Text style={s.linkMuted}>Cancel and sign in again</Text>
        </Pressable>

        <Text style={s.note}>
          {value.length === 0
            ? 'Codes change every 30 seconds.'
            : usingRecovery
              ? 'Each recovery code works once.'
              : 'If the code was rejected, wait for the next one.'}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, backgroundColor: palette.bg },
  body: { paddingHorizontal: spacing.xxl, alignItems: 'center' },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: palette.blue + '18',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
  },
  title: { fontSize: 24, fontWeight: '700', color: palette.text, marginBottom: spacing.sm },
  subtitle: {
    fontSize: 15,
    color: palette.textMuted,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: 28,
    maxWidth: 320,
  },
  input: {
    width: '100%',
    maxWidth: 320,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    fontSize: 16,
    color: palette.text,
    backgroundColor: palette.surfaceRaised,
  },
  codeInput: { textAlign: 'center', letterSpacing: 8, fontSize: 24, fontWeight: '600' },
  error: { color: palette.danger, fontSize: 14, marginTop: spacing.md, textAlign: 'center', maxWidth: 320 },
  button: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: palette.brand,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    marginTop: spacing.xl,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: palette.onPrimary, fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  link: { color: palette.blue, fontSize: 14, marginTop: 22, fontWeight: '500' },
  linkMuted: { color: palette.textMuted, fontSize: 14, marginTop: 14 },
  note: { color: palette.textMuted, fontSize: 12, marginTop: spacing.xxl, textAlign: 'center' },
});
