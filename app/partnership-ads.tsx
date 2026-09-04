import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { Loading } from '@/components/Loading';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api, type AdPermission } from '@/lib/api';
import { shortDate } from '@/lib/dates';

/**
 * Permission to run ads as your creators.
 *
 * The brand's half of Partnership Ads. Asking happens from the campaign's
 * creator list; this is where the answers land and where a live code is read.
 *
 * A code is fetched one at a time, never in the list. It is a credential — it
 * lets this brand spend money in a creator's name — and a screen holding
 * twenty of them at once is twenty chances to leak one.
 */

const PLATFORM: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  INSTAGRAM: { label: 'Instagram', icon: 'logo-instagram' },
  FACEBOOK: { label: 'Facebook', icon: 'logo-facebook' },
  TIKTOK: { label: 'TikTok', icon: 'logo-tiktok' },
};

const STATUS: Record<string, { label: string; colour: string }> = {
  REQUESTED: { label: 'Waiting on creator', colour: palette.amber },
  GRANTED: { label: 'Live', colour: palette.mint },
  DECLINED: { label: 'Declined', colour: palette.textDim },
  EXPIRED: { label: 'Expired', colour: palette.textDim },
  REVOKED: { label: 'Withdrawn', colour: palette.danger },
};

export default function PartnershipAdsScreen() {
  const { campaignId } = useLocalSearchParams<{ campaignId?: string }>();
  const [rows, setRows] = useState<AdPermission[] | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = React.useCallback(() => {
    api
      .adPermissions(campaignId ? String(campaignId) : undefined)
      .then(setRows)
      .catch(() => setRows([]));
  }, [campaignId]);
  useFocusEffect(load);

  /** Fetched on demand, one permission at a time. */
  const reveal = async (row: AdPermission) => {
    setBusy(row.id);
    try {
      const full = await api.adPermission(row.id);
      if (full.codeUnreadable) {
        /*
         * Not shown as absent. Absent reads as "the creator has not answered",
         * and they have — the stored code will not decrypt, and the brand
         * needs to ask again rather than keep waiting.
         */
        showToast(
          'error',
          'This code cannot be read',
          'Something went wrong storing it. Ask the creator to grant it again.',
        );
        return;
      }
      if (!full.authorizationCode) {
        showToast('info', 'No code to show', 'This permission is no longer live.');
        load();
        return;
      }
      setCodes((c) => ({ ...c, [row.id]: full.authorizationCode! }));
    } catch (err) {
      showToast('error', 'Could not load', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const copy = async (row: AdPermission) => {
    const code = codes[row.id];
    if (!code) return;
    await Clipboard.setStringAsync(code);
    showToast('success', 'Copied', `Paste it into ${PLATFORM[row.platform]?.label ?? 'Ads Manager'}.`);
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Partnership ads" />

      <ScrollView contentContainerStyle={s.content}>
        {rows === null ? (
          <Loading color={palette.textDim} style={{ marginVertical: spacing.xl }} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon="megaphone-outline"
            title="No permissions yet"
            subtitle="Ask a creator on one of your campaigns for permission to run ads from their handle."
          />
        ) : (
          <>
            {/* The one thing a brand must not misread about this screen. */}
            <View style={s.notice}>
              <Ionicons name="information-circle-outline" size={16} color={palette.textDim} />
              <Text style={s.noticeText}>
                Codes are issued by the creator on their own platform. Instilify passes them
                through and does not check them — if one is refused in Ads Manager, ask the
                creator to issue it again.
              </Text>
            </View>

            {rows.map((row) => {
              const status = STATUS[row.status] ?? { label: row.status, colour: palette.textDim };
              const platform = PLATFORM[row.platform] ?? {
                label: row.platform,
                icon: 'globe-outline' as const,
              };
              const code = codes[row.id];

              return (
                <View key={row.id} style={s.card}>
                  <View style={s.head}>
                    <View style={s.platformRow}>
                      <Ionicons name={platform.icon} size={18} color={palette.textDim} />
                      <Text style={s.platformName}>{platform.label}</Text>
                    </View>
                    <Text style={[s.status, { color: status.colour }]}>{status.label}</Text>
                  </View>

                  <Text style={s.creator}>{row.creator?.name ?? 'A creator'}</Text>
                  {row.campaign?.title ? <Text style={s.campaign}>{row.campaign.title}</Text> : null}

                  <Text style={s.term}>
                    {row.status === 'GRANTED' && row.expiresAt
                      ? `Runs until ${shortDate(row.expiresAt)}`
                      : `Asked ${shortDate(row.requestedAt)} · ${row.durationDays} days`}
                    {row.contentId ? ' · one post' : ' · their handle'}
                  </Text>

                  {/* A withdrawal is not a quiet state change. The brand is
                      told, because ads may still be running on the code. */}
                  {row.status === 'REVOKED' ? (
                    <Text style={s.revoked}>
                      The creator withdrew this{row.revokedReason ? `: “${row.revokedReason}”` : '.'} Stop
                      running ads under their handle.
                    </Text>
                  ) : null}

                  {row.status === 'GRANTED' ? (
                    code ? (
                      <View style={s.codeBox}>
                        <Text style={s.code} selectable numberOfLines={2}>
                          {code}
                        </Text>
                        <PressableScale
                          onPress={() => copy(row)}
                          style={s.copyBtn}
                          accessibilityRole="button"
                          accessibilityLabel="Copy the authorisation code"
                        >
                          <Text style={s.copyText}>Copy</Text>
                        </PressableScale>
                      </View>
                    ) : (
                      <PressableScale
                        onPress={() => reveal(row)}
                        disabled={busy === row.id}
                        style={[s.btn, s.revealBtn]}
                        accessibilityRole="button"
                        accessibilityLabel={`Show the authorisation code for ${row.creator?.name ?? 'this creator'}`}
                      >
                        <Text style={s.revealText}>
                          {busy === row.id ? 'Loading…' : 'Show code'}
                        </Text>
                      </PressableScale>
                    )
                  ) : null}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  notice: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
  },
  noticeText: { flex: 1, color: palette.textDim, fontSize: 12, lineHeight: 17 },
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
  creator: { color: palette.text, fontSize: 16, fontWeight: '700', marginTop: 2 },
  campaign: { color: palette.textDim, fontSize: 13 },
  term: { color: palette.textMuted, fontSize: 12, marginTop: 6 },
  revoked: { color: palette.danger, fontSize: 12, lineHeight: 17, marginTop: 6 },
  btn: { minHeight: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  revealBtn: { backgroundColor: palette.surface, marginTop: spacing.sm },
  revealText: { color: palette.primarySoft, fontSize: 14, fontWeight: '700' },
  codeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: palette.bg,
    borderWidth: 1,
    borderColor: palette.border,
  },
  code: { flex: 1, color: palette.text, fontSize: 13, fontFamily: 'monospace' },
  copyBtn: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: palette.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyText: { color: palette.primarySoft, fontSize: 13, fontWeight: '700' },
});
