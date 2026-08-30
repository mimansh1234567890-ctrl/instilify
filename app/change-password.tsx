import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';

/**
 * Changing your password without pretending you have forgotten it.
 *
 * The Settings row for this existed and had no `onPress` — a dead control on
 * the one screen where a dead control matters most. The only real route to a
 * new password was the forgot-password OTP, so a user who simply wanted to
 * change theirs had to claim they had lost it and wait for an email.
 *
 * The current password is required by the server, not just by this form: a
 * stolen session must not be enough to take an account permanently.
 */
export default function ChangePasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!current) return setError('Enter your current password.');
    if (next.length < 8) return setError('The new password must be at least 8 characters.');
    if (next !== confirm) return setError('The two new passwords do not match.');
    if (next === current) return setError('The new password must be different from the current one.');

    setError(null);
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await api.changePassword(current, next);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(
        'success',
        'Password changed',
        'Anywhere else you were signed in has been signed out.',
      );
      router.back();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // The server's own answer — "that is not your current password" is the
      // useful one, and a generic failure would hide it.
      setError(err instanceof Error ? err.message : 'Could not change it. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const field = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    placeholder: string,
  ) => (
    <>
      <Text style={s.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={(v) => {
          onChange(v);
          setError(null);
        }}
        placeholder={placeholder}
        placeholderTextColor={palette.textGhost}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        style={s.input}
        accessibilityLabel={label}
      />
    </>
  );

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Change password</ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 32 }}>
        {field('Current password', current, setCurrent, 'Your password today')}
        {field('New password', next, setNext, 'At least 8 characters')}
        {field('Confirm new password', confirm, setConfirm, 'Type it again')}

        <View style={s.noteRow}>
          <Ionicons name="information-circle-outline" size={15} color={palette.textDim} />
          <Text style={s.note}>
            Changing your password signs you out everywhere else. This device stays signed in.
          </Text>
        </View>

        {!!error && (
          <View style={s.errorRow}>
            <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
            <Text style={s.errorText}>{error}</Text>
          </View>
        )}

        <PressableScale style={[s.btn, busy && s.btnDisabled]} disabled={busy} onPress={submit}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Change password</Text>}
        </PressableScale>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },

  label: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginTop: spacing.xl, marginBottom: spacing.sm },
  input: {
    paddingHorizontal: 14, paddingVertical: 13, borderRadius: radius.md,
    backgroundColor: palette.surface, color: palette.text, fontSize: 15,
  },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 18 },
  note: { flex: 1, color: palette.textDim, fontSize: 12, lineHeight: 18 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  errorText: { flex: 1, color: palette.danger, fontSize: 13, lineHeight: 19 },
  btn: { marginTop: spacing.xxl, paddingVertical: 15, borderRadius: radius.md, backgroundColor: palette.primary, alignItems: 'center' },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
});
