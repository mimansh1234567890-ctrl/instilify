import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { Loading } from '@/components/Loading';
import { PressableScale } from '@/components/motion';
import { ReasonPrompt } from '@/components/ReasonPrompt';
import { ScreenHeader } from '@/components/ScreenHeader';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api, type AdPermission } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { shortDate } from '@/lib/dates';

/**
 * Brands asking to run ads as you.
 *
 * Meta calls it a Partnership Ad, TikTok calls it Spark Ads: the brand's paid
 * media goes out from your handle, with your name on it. It is the format
 * brands ask for most and the one a creator should think hardest about, so
 * this screen is written to make the decision legible rather than quick.
 *
 * Two things it says out loud that a normal permissions screen would not:
 * granting hands over a code Instilify never checks, and withdrawing is
 * something only you can complete, on the platform that issued it.
 */

const PLATFORM: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  INSTAGRAM: { label: 'Instagram', icon: 'logo-instagram' },
  FACEBOOK: { label: 'Facebook', icon: 'logo-facebook' },
  TIKTOK: { label: 'TikTok', icon: 'logo-tiktok' },
};

const STATUS: Record<string, { label: string; colour: string }> = {
  REQUESTED: { label: 'Waiting for you', colour: palette.amber },
  GRANTED: { label: 'Live', colour: palette.mint },
  DECLINED: { label: 'Declined', colour: palette.textDim },
  EXPIRED: { label: 'Expired', colour: palette.textDim },
  REVOKED: { label: 'Withdrawn', colour: palette.textDim },
};

/** Where the creator goes to cancel a code, per platform. */
const CANCEL_AT: Record<string, string> = {
  TIKTOK: 'TikTok → Creator Tools → Spark Ads',
  INSTAGRAM: 'Meta Business Suite → Partnerships → Ad permissions',
  FACEBOOK: 'Meta Business Suite → Partnerships → Ad permissions',
};

export default function AdPermissionsScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<AdPermission[] | null>(null);
  const [granting, setGranting] = useState<AdPermission | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = React.useCallback(() => {
    api.adPermissionRequests().then(setRows).catch(() => setRows([]));
  }, []);
  useFocusEffect(load);

  const grant = async (code: string) => {
    if (!granting) return;
    setBusy(granting.id);
    try {
      const res = await api.grantAdPermission(granting.id, code);
      setGranting(null);
      load();
      // The server's sentence, because it is the one that says nothing was
      // checked — a generic "Granted" would imply the opposite.
      showToast('success', 'Permission granted', res.notice);
    } catch (err) {
      showToast('error', 'Could not grant', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const decline = async (row: AdPermission) => {
    const ok = await confirm({
      title: `Decline ${row.brand?.name ?? 'this brand'}?`,
      message: 'They will have to ask again if they change their mind.',
      confirmLabel: 'Decline',
    });
    if (!ok) return;
    setBusy(row.id);
    try {
      await api.declineAdPermission(row.id);
      load();
    } catch (err) {
      showToast('error', 'Could not decline', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (row: AdPermission) => {
    /**
     * Warned before, not only after.
     *
     * Withdrawing here records a decision and cannot cancel the code — that
     * has to happen on the platform. Telling somebody only in the toast
     * afterwards means they have already assumed they are covered.
     */
    const ok = await confirm({
      title: 'Withdraw this permission?',
      message: `We will record it and tell the brand. We cannot cancel the code — you issued it, so only you can, in ${CANCEL_AT[row.platform] ?? 'the platform’s settings'}. Until you do, they can keep running ads under your handle.`,
      confirmLabel: 'Withdraw',
      destructive: true,
    });
    if (!ok) return;

    setBusy(row.id);
    try {
      const res = await api.revokeAdPermission(row.id);
      load();
      showToast('info', 'Withdrawn', res.notice);
    } catch (err) {
      showToast('error', 'Could not withdraw', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Advertising permission" />

      <ScrollView contentContainerStyle={s.content}>
        {rows === null ? (
          <Loading color={palette.textDim} style={{ marginVertical: spacing.xl }} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon="megaphone-outline"
            title="Nobody has asked"
            subtitle="When a brand you are working with wants to run ads from your handle, the request appears here."
          />
        ) : (
          <>
            <Text style={s.intro}>
              A brand with this permission runs paid ads from your handle, with your name on them.
              You choose the platform, the post and how long it lasts.
            </Text>

            {rows.map((row) => {
              const status = STATUS[row.status] ?? { label: row.status, colour: palette.textDim };
              const platform = PLATFORM[row.platform] ?? { label: row.platform, icon: 'globe-outline' as const };
              return (
                <View key={row.id} style={s.card}>
                  <View style={s.head}>
                    <View style={s.platformRow}>
                      <Ionicons name={platform.icon} size={18} color={palette.textDim} />
                      <Text style={s.platformName}>{platform.label}</Text>
                    </View>
                    <Text style={[s.status, { color: status.colour }]}>{status.label}</Text>
                  </View>

                  <Text style={s.brand}>{row.brand?.name ?? 'A brand'}</Text>
                  {row.campaign?.title ? (
                    <Text style={s.campaign}>{row.campaign.title}</Text>
                  ) : null}
                  {row.message ? <Text style={s.message}>“{row.message}”</Text> : null}

                  <Text style={s.term}>
                    {row.status === 'GRANTED' && row.expiresAt
                      ? `Runs until ${shortDate(row.expiresAt)}`
                      : `${row.durationDays} days if you agree`}
                    {row.contentId ? ' · one post' : ' · your handle'}
                  </Text>

                  {row.status === 'REQUESTED' ? (
                    <>
                      {/* Said before the decision, not after it. */}
                      <View style={s.warn}>
                        <Ionicons name="information-circle-outline" size={15} color={palette.amber} />
                        <Text style={s.warnText}>
                          You generate the code in {platform.label} and paste it here. We pass it
                          straight to the brand — we do not check it, and we cannot cancel it for
                          you later.
                        </Text>
                      </View>

                      <View style={s.actions}>
                        <PressableScale
                          onPress={() => setGranting(row)}
                          disabled={busy === row.id}
                          style={[s.btn, s.grantBtn]}
                          accessibilityRole="button"
                          accessibilityLabel={`Grant ${row.brand?.name ?? 'this brand'} permission to advertise as you`}
                        >
                          <Text style={s.grantText}>Grant</Text>
                        </PressableScale>
                        <PressableScale
                          onPress={() => decline(row)}
                          disabled={busy === row.id}
                          style={[s.btn, s.plainBtn]}
                          accessibilityRole="button"
                          accessibilityLabel={`Decline ${row.brand?.name ?? 'this brand'}`}
                        >
                          <Text style={s.plainText}>Decline</Text>
                        </PressableScale>
                      </View>
                    </>
                  ) : row.status === 'GRANTED' ? (
                    <PressableScale
                      onPress={() => revoke(row)}
                      disabled={busy === row.id}
                      style={[s.btn, s.plainBtn, { marginTop: spacing.sm }]}
                      accessibilityRole="button"
                      accessibilityLabel="Withdraw this permission"
                    >
                      <Text style={s.plainText}>Withdraw</Text>
                    </PressableScale>
                  ) : row.status === 'REVOKED' ? (
                    // Repeated on the row, because the toast is long gone by
                    // the time somebody comes back to check.
                    <Text style={s.after}>
                      Recorded. Cancel the code itself in {CANCEL_AT[row.platform] ?? 'the platform’s settings'}.
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>

      <ReasonPrompt
        visible={granting !== null}
        title="Paste the code"
        description={
          granting
            ? `Generate an ad authorisation code in ${PLATFORM[granting.platform]?.label ?? granting.platform} and paste it here. It goes to ${granting.brand?.name ?? 'the brand'} exactly as you paste it — we do not check it.`
            : ''
        }
        placeholder="Authorisation code"
        confirmLabel="Grant"
        minLength={4}
        maxLength={500}
        submitting={busy === granting?.id}
        onSubmit={grant}
        onCancel={() => setGranting(null)}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  intro: { color: palette.textDim, fontSize: 13, lineHeight: 19 },
  card: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 4,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  platformRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  platformName: { color: palette.textDim, fontSize: 12, fontWeight: '700' },
  status: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  brand: { color: palette.text, fontSize: 16, fontWeight: '700', marginTop: 2 },
  campaign: { color: palette.textDim, fontSize: 13 },
  message: { color: palette.textDim, fontSize: 13, lineHeight: 19, marginTop: 4, fontStyle: 'italic' },
  term: { color: palette.textMuted, fontSize: 12, marginTop: 6 },
  warn: {
    flexDirection: 'row',
    gap: 6,
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: alpha(palette.amber, 0.08),
  },
  warnText: { flex: 1, color: palette.textDim, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  btn: { flex: 1, minHeight: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  grantBtn: { backgroundColor: alpha(palette.mint, 0.16) },
  grantText: { color: palette.mint, fontSize: 14, fontWeight: '700' },
  plainBtn: { backgroundColor: palette.surface },
  plainText: { color: palette.text, fontSize: 14, fontWeight: '700' },
  after: { color: palette.textMuted, fontSize: 12, lineHeight: 17, marginTop: 6 },
});
