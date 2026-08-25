import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { alpha, palette, radius, spacing } from '@/constants/theme';
import type { StepUpAction } from '@/lib/api';
import { canSubmit, factorFor, messageFor, type StepUpInput } from '@/lib/stepUp';

/**
 * Asking someone to confirm they are still there, for one specific action.
 *
 * One component rather than a copy per screen. The three callers — disabling
 * two-factor, replacing recovery codes and moving a payout destination — have
 * identical rules, and the copy that drifted would be the one that quietly
 * offered a password on an account protected by a second factor.
 *
 * It collects the factor and hands it up. It does not obtain the proof itself,
 * because the caller has to spend that proof on the operation it belongs to,
 * and a proof that lived in this component would outlive the decision the user
 * made.
 */
export function StepUpPrompt({
  visible,
  action,
  title,
  description,
  confirmLabel,
  twoFactorEnabled,
  submitting,
  error,
  onSubmit,
  onCancel,
}: {
  visible: boolean;
  action: StepUpAction;
  title: string;
  description: string;
  confirmLabel: string;
  twoFactorEnabled: boolean;
  submitting: boolean;
  error: string | null;
  onSubmit: (input: StepUpInput) => void;
  onCancel: () => void;
}) {
  const factor = factorFor(twoFactorEnabled);

  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [password, setPassword] = useState('');
  const [usingRecovery, setUsingRecovery] = useState(false);

  /**
   * Nothing typed here survives the prompt closing.
   *
   * A password or a recovery code left in state would sit in memory long after
   * the decision it belonged to, and would be presented pre-filled the next
   * time — for a different action.
   */
  useEffect(() => {
    if (!visible) {
      setCode('');
      setRecoveryCode('');
      setPassword('');
      setUsingRecovery(false);
    }
  }, [visible]);

  const input: StepUpInput =
    factor === 'password'
      ? { password }
      : usingRecovery
        ? { recoveryCode }
        : { code };

  const ready = canSubmit(factor, input);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={submitting ? undefined : onCancel}
    >
      <View style={s.backdrop}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={s.sheet} accessibilityViewIsModal>
            <View style={s.badge}>
              <Ionicons name="lock-closed-outline" size={22} color={palette.blue} />
            </View>

            <Text style={s.title} accessibilityRole="header">
              {title}
            </Text>
            <Text style={s.description}>{description}</Text>

            {factor === 'password' ? (
              <TextInput
                style={s.input}
                value={password}
                onChangeText={setPassword}
                placeholder="Your password"
                placeholderTextColor={palette.textMuted}
                secureTextEntry
                autoCapitalize="none"
                editable={!submitting}
                accessibilityLabel="Your password"
                returnKeyType="go"
                onSubmitEditing={() => ready && !submitting && onSubmit(input)}
              />
            ) : usingRecovery ? (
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
                onSubmitEditing={() => ready && !submitting && onSubmit(input)}
              />
            ) : (
              <TextInput
                style={[s.input, s.codeInput]}
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                placeholderTextColor={palette.textMuted}
                keyboardType="number-pad"
                maxLength={6}
                autoFocus
                editable={!submitting}
                accessibilityLabel="Six digit code from your authenticator app"
                returnKeyType="go"
                onSubmitEditing={() => ready && !submitting && onSubmit(input)}
              />
            )}

            {error ? (
              <Text style={s.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}

            <Pressable
              style={[s.confirm, (!ready || submitting) && s.disabled]}
              // Guarded here as well as disabled: a second tap arriving during
              // the request would spend a recovery code twice.
              onPress={() => ready && !submitting && onSubmit(input)}
              disabled={!ready || submitting}
              accessibilityRole="button"
              accessibilityState={{ disabled: !ready || submitting, busy: submitting }}
              accessibilityLabel={confirmLabel}
            >
              {submitting ? (
                <View style={s.row}>
                  <ActivityIndicator size="small" color="#fff" />
                  <Text style={s.confirmText}>Verifying…</Text>
                </View>
              ) : (
                <Text style={s.confirmText}>{confirmLabel}</Text>
              )}
            </Pressable>

            {factor === 'totp' ? (
              <Pressable
                onPress={() => {
                  setUsingRecovery((v) => !v);
                  setCode('');
                  setRecoveryCode('');
                }}
                disabled={submitting}
                accessibilityRole="button"
                hitSlop={8}
              >
                <Text style={s.link}>
                  {usingRecovery ? 'Use my authenticator app' : 'Use a recovery code instead'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={onCancel}
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              hitSlop={8}
            >
              <Text style={s.cancel}>Cancel</Text>
            </Pressable>

            {/* Names the action so a proof can never be mistaken for a
                general-purpose confirmation. */}
            <Text style={s.footnote}>This confirms only: {readable(action)}.</Text>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function readable(action: StepUpAction): string {
  switch (action) {
    case 'DISABLE_TWO_FACTOR':
      return 'turning off two-factor authentication';
    case 'REGENERATE_RECOVERY_CODES':
      return 'replacing your recovery codes';
    case 'CHANGE_PAYOUT_ACCOUNT':
      return 'changing where your payouts go';
    case 'DELETE_ACCOUNT':
      return 'permanently deleting your account';
    case 'EXPORT_DATA':
      return 'downloading a copy of all your data';
  }
}

export { messageFor };

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: palette.surfaceHigh,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.lg,
    alignItems: 'center',
  },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: alpha(palette.blue, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  title: { fontSize: 17, fontWeight: '700', color: palette.text, textAlign: 'center' },
  description: {
    fontSize: 13,
    lineHeight: 19,
    color: palette.textMuted,
    textAlign: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  input: {
    width: '100%',
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    fontSize: 15,
    color: palette.text,
  },
  codeInput: { textAlign: 'center', letterSpacing: 8, fontSize: 22, fontWeight: '600' },
  error: { color: palette.danger, fontSize: 13, textAlign: 'center', marginTop: spacing.md },
  confirm: {
    width: '100%',
    backgroundColor: palette.brand,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  disabled: { opacity: 0.5 },
  confirmText: { color: palette.onPrimary, fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  link: { color: palette.blue, fontSize: 13, marginTop: spacing.md, fontWeight: '500' },
  cancel: { color: palette.textMuted, fontSize: 13, marginTop: spacing.md },
  footnote: {
    color: palette.textDim,
    fontSize: 11,
    marginTop: spacing.lg,
    textAlign: 'center',
  },
});
