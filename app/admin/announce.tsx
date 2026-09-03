import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { useStaff } from '@/lib/useStaff';

/**
 * An announcement to everyone who can sign in.
 *
 * Written as ordinary notifications — one row per recipient — so it lands in
 * the list people already read and counts toward the badge they already see.
 * A separate banner model would have got none of that for free.
 *
 * There is no edit and no recall, so the screen shows the message the way it
 * will arrive before it will send it. Reserved for SUPER_ADMIN on the server
 * for the same reason.
 */

const AUDIENCES = [
  { value: '', label: 'Everyone', hint: 'Every account that can sign in' },
  { value: 'CREATOR', label: 'Creators', hint: 'Creator accounts only' },
  { value: 'BRAND', label: 'Brands', hint: 'Brand accounts only' },
  { value: 'AGENCY', label: 'Agencies', hint: 'Agency accounts only' },
];

export default function AdminAnnounce() {
  const { canReplayWebhooks: isSuperAdmin } = useStaff();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [role, setRole] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const ready = title.trim().length >= 3 && body.trim().length >= 3;
  const audience = AUDIENCES.find((a) => a.value === role) ?? AUDIENCES[0];

  const send = async () => {
    setBusy(true);
    try {
      const res = (await api.opsAnnounce({
        title: title.trim(),
        body: body.trim(),
        ...(role ? { role } : {}),
      })) as { sent: number };
      showToast('success', 'Sent', `${res.sent} people will see it in their notifications.`);
      setTitle(''); setBody(''); setConfirming(false);
    } catch (e) {
      showToast('error', 'Not sent', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Announcement" />
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">

        {!isSuperAdmin ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Not your level</Text>
            <Text style={s.cardBody}>
              Announcements reach every account and cannot be taken back, so they are reserved for
              full operator access. The server refuses this regardless of what this screen shows.
            </Text>
          </View>
        ) : null}

        <Text style={s.label}>Who sees it</Text>
        <View style={s.audienceRow}>
          {AUDIENCES.map((a) => (
            <PressableScale
              key={a.value || 'all'}
              style={[s.chip, role === a.value && s.chipOn]}
              accessibilityRole="button"
              accessibilityLabel={`${a.label} — ${a.hint}`}
              onPress={() => setRole(a.value)}>
              <Text style={[s.chipText, role === a.value && s.chipTextOn]}>{a.label}</Text>
            </PressableScale>
          ))}
        </View>
        <Text style={s.hint}>{audience.hint}. Suspended and deleted accounts are skipped — neither can sign in to read it.</Text>

        <Text style={s.label}>Title</Text>
        <TextInput
          style={s.input}
          value={title}
          onChangeText={setTitle}
          maxLength={120}
          placeholder="Scheduled maintenance"
          placeholderTextColor={palette.textGhost}
          accessibilityLabel="Announcement title"
        />

        <Text style={s.label}>Message</Text>
        <TextInput
          style={[s.input, s.multiline]}
          value={body}
          onChangeText={setBody}
          multiline
          maxLength={1000}
          placeholder="Payouts pause at 02:00 IST for about an hour. Nothing already in escrow is affected."
          placeholderTextColor={palette.textGhost}
          accessibilityLabel="Announcement message"
        />
        <Text style={s.counter}>{body.length} of 1000</Text>

        {/* Shown the way it will arrive, because there is no edit and no
            recall once it is sent. */}
        <Text style={s.label}>How it will arrive</Text>
        <View style={s.preview}>
          <Ionicons name="megaphone" size={18} color={palette.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.previewTitle}>{title.trim() || 'Your title'}</Text>
            <Text style={s.previewBody}>{body.trim() || 'Your message.'}</Text>
          </View>
        </View>

        {!confirming ? (
          <PressableScale
            style={[s.primary, (!ready || !isSuperAdmin) && s.primaryOff]}
            disabled={!ready || !isSuperAdmin}
            accessibilityRole="button"
            accessibilityLabel={
              !ready ? 'Send — a title and a message are required' : `Send this to ${audience.label.toLowerCase()}`
            }
            onPress={() => setConfirming(true)}>
            <Text style={s.primaryText}>Send</Text>
          </PressableScale>
        ) : (
          <View style={s.confirm}>
            <Text
              style={s.confirmText}
              accessibilityLiveRegion="polite"
              {...(Platform.OS === 'web' ? { role: 'status', 'aria-live': 'polite' } : null)}>
              This goes to {audience.label.toLowerCase()} and cannot be edited or taken back.
            </Text>
            <View style={s.confirmRow}>
              <PressableScale
                style={s.secondary}
                accessibilityRole="button"
                accessibilityLabel="Go back without sending"
                onPress={() => setConfirming(false)}>
                <Text style={s.secondaryText}>Back</Text>
              </PressableScale>
              <PressableScale
                style={[s.primary, { flex: 1 }, busy && s.primaryOff]}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Send the announcement now"
                onPress={send}>
                <Text style={s.primaryText}>{busy ? 'Sending…' : 'Send it'}</Text>
              </PressableScale>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2 },
  label: {
    color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.5,
    textTransform: 'uppercase', marginTop: spacing.lg, marginBottom: spacing.xs,
  },
  hint: { color: palette.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: spacing.xs },
  audienceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md, minHeight: 40, borderRadius: radius.pill,
    justifyContent: 'center', backgroundColor: palette.surface,
  },
  chipOn: { backgroundColor: alpha(palette.primary, 0.18) },
  chipText: { color: palette.textMuted, fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: palette.primary },
  input: {
    backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md,
    minHeight: 48, color: palette.text, fontSize: 15,
  },
  multiline: { minHeight: 120, paddingTop: spacing.md, textAlignVertical: 'top' },
  counter: { color: palette.textDim, fontSize: 11.5, textAlign: 'right', marginTop: 4 },
  preview: {
    flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg,
    backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border,
  },
  previewTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  previewBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 3 },
  primary: {
    minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
    backgroundColor: palette.primary, marginTop: spacing.xl, paddingHorizontal: spacing.lg,
  },
  primaryOff: { backgroundColor: palette.surfaceHigh },
  primaryText: { color: palette.onPrimary, fontWeight: '700', fontSize: 15 },
  secondary: {
    minHeight: 52, minWidth: 96, borderRadius: radius.md, alignItems: 'center',
    justifyContent: 'center', backgroundColor: palette.surfaceHigh, marginTop: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  secondaryText: { color: palette.text, fontWeight: '600', fontSize: 15 },
  confirm: { marginTop: spacing.lg },
  confirmText: { color: palette.amber, fontSize: 13.5, lineHeight: 20 },
  confirmRow: { flexDirection: 'row', gap: spacing.sm },
  card: {
    padding: spacing.lg, borderRadius: radius.lg, backgroundColor: alpha(palette.amber, 0.08),
    borderWidth: 1, borderColor: alpha(palette.amber, 0.3),
  },
  cardTitle: { color: palette.amber, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
});
