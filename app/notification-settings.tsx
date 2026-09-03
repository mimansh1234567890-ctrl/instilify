import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Loading } from '@/components/Loading';
import { ScreenHeader } from '@/components/ScreenHeader';
import { showToast } from '@/components/Toast';
import { Toggle } from '@/components/Toggle';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api, type PushPreferences } from '@/lib/api';

/**
 * What you are willing to be interrupted about.
 *
 * Only push. Everything still appears in the notification list, because that
 * list is the record of what happened to deals you had money in — a switch
 * that could erase it would leave you unable to find your own history.
 *
 * Payment and escrow have no switch here because the server has no column for
 * them. Rather than showing a disabled toggle, which reads as something broken,
 * the section below says plainly that money always gets through and why.
 */

const ROWS: { key: keyof PushPreferences; title: string; desc: string }[] = [
  { key: 'pushMessage', title: 'Messages', desc: 'Somebody sends you a message.' },
  { key: 'pushApplication', title: 'Applications and offers', desc: 'A creator applies, or an offer is made or answered.' },
  { key: 'pushMilestone', title: 'Milestones', desc: 'Work is submitted, approved, or sent back for changes.' },
  { key: 'pushContract', title: 'Contracts', desc: 'An agreement is ready to sign, or has been signed.' },
  { key: 'pushCampaign', title: 'Campaigns', desc: 'A campaign you are part of changes.' },
  { key: 'pushReview', title: 'Reviews', desc: 'Somebody leaves you a review, or replies to one.' },
  { key: 'pushSystem', title: 'Announcements', desc: 'Occasional messages from the Instilify team.' },
];

export default function NotificationSettingsScreen() {
  const [prefs, setPrefs] = useState<PushPreferences | null>(null);
  const [saving, setSaving] = useState<keyof PushPreferences | null>(null);

  useEffect(() => {
    api.getPushPreferences().then(setPrefs).catch(() => {
      showToast('error', 'Could not load settings', 'Pull down to try again.');
    });
  }, []);

  const toggle = async (key: keyof PushPreferences) => {
    if (!prefs) return;
    const next = !prefs[key];

    // Moved before the request so the switch answers the tap. Put back below
    // if the server refuses — a switch that stays where you left it after a
    // failed save is a setting you believe is applied and is not.
    setPrefs({ ...prefs, [key]: next });
    setSaving(key);
    try {
      const saved = await api.updatePushPreferences({ [key]: next });
      setPrefs(saved);
    } catch (err) {
      setPrefs((current) => (current ? { ...current, [key]: !next } : current));
      showToast('error', 'Could not save', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSaving(null);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Notifications" />

      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.intro}>
          These control pushes to your phone. Everything still appears in your notification list
          either way — that list is the record of what happened to your deals.
        </Text>

        {prefs === null ? (
          <Loading color={palette.textDim} style={{ marginVertical: spacing.xl }} />
        ) : (
          <>
            <View style={s.group}>
              {ROWS.map((row) => (
                <View key={row.key} style={s.row}>
                  <View style={s.rowMain}>
                    <Text style={s.rowTitle}>{row.title}</Text>
                    <Text style={s.rowDesc}>{row.desc}</Text>
                  </View>
                  <Toggle
                    value={prefs[row.key]}
                    onValueChange={() => toggle(row.key)}
                    disabled={saving !== null}
                    label={`${row.title} push notifications`}
                  />
                </View>
              ))}
            </View>

            {/* Not a disabled switch. A control that cannot move reads as
                broken; a sentence reads as a decision. */}
            <View style={s.locked}>
              <Ionicons name="lock-closed" size={16} color={palette.mint} />
              <View style={{ flex: 1 }}>
                <Text style={s.lockedTitle}>Money always reaches you</Text>
                <Text style={s.lockedBody}>
                  Payments and escrow — funded, released, refunded — cannot be turned off. They are
                  how you notice money moving when you did not expect it. To stop all pushes, turn
                  Instilify notifications off in your phone&apos;s settings.
                </Text>
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  intro: { color: palette.textDim, fontSize: 13, lineHeight: 19 },
  group: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  rowMain: { flex: 1 },
  rowTitle: { color: palette.text, fontSize: 15, fontWeight: '600' },
  rowDesc: { color: palette.textDim, fontSize: 13, lineHeight: 18, marginTop: 2 },
  locked: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: alpha(palette.mint, 0.08),
    borderWidth: 1,
    borderColor: alpha(palette.mint, 0.2),
  },
  lockedTitle: { color: palette.text, fontSize: 14, fontWeight: '700' },
  lockedBody: { color: palette.textDim, fontSize: 13, lineHeight: 19, marginTop: 3 },
});
