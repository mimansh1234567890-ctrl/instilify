import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { alpha, palette, radius, spacing } from '@/constants/theme';
import type { ReportReason } from '@/lib/api';

/**
 * Reporting an account to staff.
 *
 * `ReasonPrompt` next door covers "say why" in free text. This one needs a
 * reason *code* as well, because staff sort the queue by it and because the
 * code decides urgency — harassment goes to the front, a payment taken
 * off-platform close behind it.
 *
 * Both are asked at once rather than in two steps. A picker followed by a text
 * box is two decisions for something somebody is doing while upset, and the
 * second screen is where people give up.
 */

/**
 * Written for the person reporting, not for the queue.
 *
 * The enum values are the server's vocabulary; nobody being harassed thinks
 * "INAPPROPRIATE_CONTENT". The hint under each is what actually disambiguates
 * two that sound alike — "scam" and "off-platform payment" are the pair people
 * mix up, and they lead to different staff actions.
 */
const REASONS: { value: ReportReason; label: string; hint: string }[] = [
  { value: 'HARASSMENT', label: 'Harassment or abuse', hint: 'Threats, insults, or repeated unwanted contact' },
  { value: 'OFF_PLATFORM_PAYMENT', label: 'Asked to pay outside Instilify', hint: 'UPI, bank transfer — escrow cannot protect either of you' },
  { value: 'SCAM', label: 'Scam or fraud', hint: 'Fake brief, fake brand, or work that was never going to be paid' },
  { value: 'IMPERSONATION', label: 'Pretending to be someone else', hint: 'Using another person or company’s identity' },
  { value: 'SPAM', label: 'Spam', hint: 'The same pitch sent to everybody' },
  { value: 'INAPPROPRIATE_CONTENT', label: 'Inappropriate content', hint: 'Sexual, violent, or hateful material' },
  { value: 'OTHER', label: 'Something else', hint: 'Tell us below' },
];

/** The server refuses anything shorter; a control that lets you submit what
 *  the server will refuse is a control that wastes your time. */
const MIN_DETAIL = 10;

export function ReportSheet({
  visible,
  subjectName,
  submitting = false,
  onSubmit,
  onBlock,
  onCancel,
}: {
  visible: boolean;
  subjectName: string;
  submitting?: boolean;
  onSubmit: (reason: ReportReason, detail: string) => void;
  /**
   * Blocking, offered here rather than behind its own control.
   *
   * A native action sheet is iOS-only — the same hole `lib/confirm.ts` was
   * written to close — so a chooser would need a third modal primitive to
   * offer two options. They also belong together: somebody who opened this
   * wants the person to stop, and blocking is the half of that they can do
   * themselves, immediately, without waiting for staff.
   */
  onBlock?: () => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState('');

  // Cleared on open, not on close: otherwise the next person reported inherits
  // the last one's accusation.
  useEffect(() => {
    if (visible) {
      setReason(null);
      setDetail('');
    }
  }, [visible]);

  const trimmed = detail.trim();
  const ready = reason !== null && trimmed.length >= MIN_DETAIL && !submitting;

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
              Report {subjectName}
            </Text>
            {/* No promise about the outcome. We do not tell a reporter what was
                decided about another account, and saying "we will remove them"
                here would be a promise nobody can keep. */}
            <Text style={s.description}>
              This goes to our team. We read every report, and we do not share what we decide
              about another account.
            </Text>

            {/* Above the reasons, not buried under them: it is the faster
                remedy and it does not need staff. */}
            {onBlock ? (
              <Pressable
                onPress={onBlock}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel={`Block ${subjectName} instead of reporting`}
                style={({ pressed }) => [s.blockRow, pressed && s.pressed]}
              >
                <Text style={s.blockLabel}>Block instead</Text>
                <Text style={s.reasonHint}>
                  Stops messages between you straight away. No staff involved.
                </Text>
              </Pressable>
            ) : null}

            <ScrollView style={s.reasons} keyboardShouldPersistTaps="handled">
              {REASONS.map((r) => {
                const on = reason === r.value;
                return (
                  <Pressable
                    key={r.value}
                    onPress={() => setReason(r.value)}
                    disabled={submitting}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on, disabled: submitting }}
                    accessibilityLabel={`${r.label}. ${r.hint}`}
                    style={({ pressed }) => [s.reason, on && s.reasonOn, pressed && s.pressed]}
                  >
                    <Text style={[s.reasonLabel, on && s.reasonLabelOn]}>{r.label}</Text>
                    <Text style={s.reasonHint}>{r.hint}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <TextInput
              style={s.input}
              value={detail}
              onChangeText={setDetail}
              placeholder="What happened? Dates and specifics help."
              placeholderTextColor={palette.textMuted}
              multiline
              numberOfLines={4}
              maxLength={2000}
              editable={!submitting}
              accessibilityLabel="What happened"
              textAlignVertical="top"
            />

            {/* Only once they have started — telling somebody their empty box
                is too short is noise. */}
            {trimmed.length > 0 && trimmed.length < MIN_DETAIL ? (
              <Text style={s.hint}>A little more — at least {MIN_DETAIL} characters.</Text>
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
                onPress={() => ready && onSubmit(reason!, trimmed)}
                disabled={!ready}
                accessibilityRole="button"
                accessibilityLabel="Send report"
                accessibilityState={{ disabled: !ready, busy: submitting }}
                style={({ pressed }) => [
                  s.btn,
                  s.danger,
                  !ready && s.disabled,
                  pressed && ready && s.pressed,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={palette.text} />
                ) : (
                  <Text style={s.dangerText}>Send report</Text>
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
    maxHeight: '88%',
  },
  title: { fontSize: 20, fontWeight: '700', color: palette.text },
  description: { fontSize: 14, lineHeight: 20, color: palette.textDim },
  blockRow: {
    borderWidth: 1,
    borderColor: alpha(palette.danger, 0.4),
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.xs,
    backgroundColor: alpha(palette.danger, 0.08),
  },
  blockLabel: { fontSize: 15, fontWeight: '700', color: palette.danger },
  reasons: { maxHeight: 240, marginTop: spacing.sm },
  reason: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    backgroundColor: palette.bg,
  },
  reasonOn: { borderColor: palette.primary, backgroundColor: alpha(palette.primary, 0.1) },
  reasonLabel: { fontSize: 15, fontWeight: '600', color: palette.text },
  reasonLabelOn: { color: palette.primarySoft },
  reasonHint: { fontSize: 12, lineHeight: 17, color: palette.textDim, marginTop: 2 },
  input: {
    minHeight: 88,
    backgroundColor: palette.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.md,
    fontSize: 15,
    lineHeight: 21,
    color: palette.text,
  },
  hint: { fontSize: 13, color: palette.textMuted },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  btn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancel: { backgroundColor: palette.surfaceRaised },
  cancelText: { fontSize: 15, fontWeight: '600', color: palette.text },
  danger: { backgroundColor: palette.danger },
  dangerText: { fontSize: 15, fontWeight: '700', color: palette.text },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.85 },
});
