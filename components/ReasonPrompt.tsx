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

/**
 * Asking someone to say why, on every platform this ships to.
 *
 * `Alert.prompt` is iOS-only. On Android and web it is `undefined`, and the two
 * places that reached for it failed in opposite directions: filing a dispute was
 * written as `Alert.prompt?.(…)`, so tapping it did nothing at all, while
 * declining an application fell through to doing it immediately with no dialog
 * and no reason asked. One control was dead and the other was dangerous.
 *
 * `Alert.alert` has the same hole and `lib/confirm.ts` already covers it for
 * yes-or-no. This is the same idea where an answer is a sentence: React
 * Native's `Modal` renders on iOS, Android and react-native-web alike, so there
 * is one path rather than three.
 *
 * `minLength` is not decoration. A cancellation reason is validated at 3
 * characters by the server, and a control that lets someone submit something
 * the server will refuse is a control that wastes their time.
 */
export function ReasonPrompt({
  visible,
  title,
  description,
  placeholder,
  confirmLabel = 'Confirm',
  destructive = false,
  minLength = 3,
  maxLength = 1000,
  submitting = false,
  onSubmit,
  onCancel,
}: {
  visible: boolean;
  title: string;
  description: string;
  placeholder: string;
  confirmLabel?: string;
  destructive?: boolean;
  minLength?: number;
  maxLength?: number;
  submitting?: boolean;
  onSubmit: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');

  // Cleared on open, not on close: leaving it behind would show the last
  // reason to whoever opens it next, on a different deal.
  useEffect(() => {
    if (visible) setReason('');
  }, [visible]);

  const trimmed = reason.trim();
  const ready = trimmed.length >= minLength && !submitting;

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
            <Text style={s.title} accessibilityRole="header">
              {title}
            </Text>
            <Text style={s.description}>{description}</Text>

            <TextInput
              style={s.input}
              value={reason}
              onChangeText={setReason}
              placeholder={placeholder}
              placeholderTextColor={palette.textMuted}
              multiline
              numberOfLines={4}
              maxLength={maxLength}
              editable={!submitting}
              autoFocus
              accessibilityLabel={title}
              textAlignVertical="top"
            />

            {/*
              * Only once they have started. Telling somebody their empty box is
              * too short is noise; telling them at four characters is help.
              */}
            {trimmed.length > 0 && trimmed.length < minLength ? (
              <Text style={s.hint}>
                A little more — at least {minLength} characters.
              </Text>
            ) : null}

            <View style={s.actions}>
              <Pressable
                onPress={onCancel}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                style={({ pressed }) => [s.btn, s.cancel, pressed && s.pressed]}
              >
                <Text style={s.cancelText}>Cancel</Text>
              </Pressable>

              <Pressable
                onPress={() => ready && onSubmit(trimmed)}
                disabled={!ready}
                accessibilityRole="button"
                accessibilityLabel={confirmLabel}
                accessibilityState={{ disabled: !ready, busy: submitting }}
                style={({ pressed }) => [
                  s.btn,
                  destructive ? s.danger : s.primary,
                  !ready && s.disabled,
                  pressed && ready && s.pressed,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={palette.brandInk} />
                ) : (
                  <Text style={[s.confirmText, destructive && s.dangerText]}>{confirmLabel}</Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: alpha('#000000', 0.6),
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { fontSize: 20, fontWeight: '700', color: palette.text },
  description: { fontSize: 15, lineHeight: 21, color: palette.textDim },
  input: {
    minHeight: 96,
    backgroundColor: palette.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.md,
    fontSize: 15,
    lineHeight: 21,
    color: palette.text,
    marginTop: spacing.xs,
  },
  hint: { fontSize: 13, color: palette.textMuted },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  // 44pt minimum, which is also what makes these comfortable to hit.
  btn: { flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  cancel: { backgroundColor: alpha(palette.textFaint, 0.1) },
  primary: { backgroundColor: palette.brand },
  danger: { backgroundColor: palette.danger },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.85 },
  cancelText: { fontSize: 15, fontWeight: '600', color: palette.textDim },
  confirmText: { fontSize: 15, fontWeight: '700', color: palette.brandInk },
  dangerText: { color: '#FFFFFF' },
});
