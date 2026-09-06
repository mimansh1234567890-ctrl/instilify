import React from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { fromMinor, money, percentFromBps } from '@/lib/money';
import { useServerData } from '@/lib/useServerData';

/**
 * A creator's affiliate codes, and what they have earned.
 *
 * Four states with genuinely different meanings, and the screen says which
 * is which rather than adding them into one "earnings" figure: money in the
 * refund window is not money you can spend, and money clawed back was never
 * yours. A single total would be the friendliest lie available here.
 */

type Earnings = {
  pendingMinor: number;
  confirmedMinor: number;
  releasedMinor: number;
  clawedBackMinor: number;
  counts: Record<string, number>;
};

type Code = {
  id: string;
  code: string;
  status: string;
  discountBps: number | null;
  redemptionCount: number;
  revenueMinor: number;
  maxRedemptions: number | null;
  expiresAt: string | null;
  createdAt: string;
  campaign: { id: string; title: string } | null;
};

const STATUS: Record<string, { label: string; colour: string }> = {
  ACTIVE: { label: 'Active', colour: palette.mint },
  PAUSED: { label: 'Paused', colour: palette.amber },
  EXPIRED: { label: 'Expired', colour: palette.textDim },
  REVOKED: { label: 'Revoked', colour: palette.danger },
};

export default function MyCodesScreen() {
  const router = useRouter();
  const earnings = useServerData(
    () => api.getMyAffiliateEarnings() as Promise<Earnings>,
    null as Earnings | null,
  );
  const codes = useServerData(() => api.getMyPromoCodes() as Promise<Code[]>, [] as Code[]);

  const reload = () => { earnings.reload(); codes.reload(); };

  const copy = async (code: string) => {
    await Clipboard.setStringAsync(code);
    showToast('success', 'Copied', `${code} is on your clipboard.`);
  };

  if (earnings.source === 'loading' && codes.source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Affiliate codes" />
        <Loading label="Loading your codes and earnings" />
      </SafeAreaView>
    );
  }

  const e = earnings.data;

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Affiliate codes" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {/*
          * The other half of affiliate attribution.
          *
          * A code is typed at a checkout; a link is clicked. Both credit the
          * same creator and both appear in the same earnings above, and until
          * now only one of them had a way in — `/tracking-links` existed, was
          * 253 lines, and nothing anywhere opened it.
          */}
        <PressableScale
          onPress={() => router.push('/tracking-links')}
          style={s.linkRow}
          accessibilityRole="button"
          accessibilityLabel="Your tracking links">
          <View style={{ flex: 1 }}>
            <Text style={s.linkTitle}>Tracking links</Text>
            <Text style={s.linkBody}>Links you can share, and what each has driven</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={palette.textDim} />
        </PressableScale>

        {!earnings.loaded ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Earnings not loaded</Text>
            <Text style={s.cardBody}>
              {earnings.source === 'expired'
                ? 'Sign in again to see what you have earned.'
                : 'Could not reach the server. This is not the same as having earned nothing.'}
            </Text>
          </View>
        ) : (
          <>
            {/* Confirmed leads: it is the number a creator can plan around. */}
            <View style={s.hero}>
              <Text style={s.heroLabel}>Confirmed and waiting to be paid</Text>
              <Text style={s.heroValue}>{money(fromMinor(e?.confirmedMinor ?? 0))}</Text>
              <Text style={s.heroNote}>
                Past the brand&apos;s refund window. It is released with the campaign&apos;s escrow.
              </Text>
              {/* The question this screen does not answer: when. */}
              <PressableScale
                style={s.whenLink}
                accessibilityRole="button"
                accessibilityLabel="See everything coming in, and when"
                onPress={() => router.push('/incoming')}>
                <Text style={s.whenText}>See when everything lands</Text>
                <Ionicons name="chevron-forward" size={14} color={palette.primary} />
              </PressableScale>
            </View>

            <View style={s.states}>
              {[
                {
                  k: 'In the refund window',
                  v: e?.pendingMinor ?? 0,
                  why: 'Earned, and not yours to count on until the window passes.',
                  colour: palette.amber,
                },
                {
                  k: 'Already paid',
                  v: e?.releasedMinor ?? 0,
                  why: 'Released to your wallet.',
                  colour: palette.mint,
                },
                {
                  k: 'Reversed',
                  v: e?.clawedBackMinor ?? 0,
                  why: 'The buyer returned it, so the sale did not stand.',
                  colour: palette.textDim,
                },
              ].map((row) => (
                <View key={row.k} style={s.stateRow}>
                  <View style={[s.dot, { backgroundColor: row.colour }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.stateLabel}>{row.k}</Text>
                    <Text style={s.stateWhy}>{row.why}</Text>
                  </View>
                  <Text style={s.stateValue}>{money(fromMinor(row.v))}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        <Text style={s.section}>Your codes</Text>

        {!codes.loaded ? (
          <View style={s.card}>
            <Text style={s.cardBody}>Your codes did not load.</Text>
          </View>
        ) : codes.data.length === 0 ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>No codes yet</Text>
            <Text style={s.cardBody}>
              A brand issues you one when you join an affiliate campaign. Every sale someone makes
              with it earns you a share.
            </Text>
          </View>
        ) : (
          codes.data.map((c) => {
            const status = STATUS[c.status] ?? { label: c.status, colour: palette.textDim };
            return (
              <View key={c.id} style={s.codeCard}>
                <View style={s.codeTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.campaign} numberOfLines={1}>
                      {c.campaign?.title ?? 'Campaign'}
                    </Text>
                    <Text style={s.codeText} selectable>{c.code}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: alpha(status.colour, 0.15) }]}>
                    <Text style={[s.badgeText, { color: status.colour }]}>{status.label}</Text>
                  </View>
                </View>

                <PressableScale
                  style={s.copy}
                  accessibilityRole="button"
                  accessibilityLabel={`Copy the code ${c.code}`}
                  onPress={() => copy(c.code)}>
                  <Ionicons name="copy-outline" size={15} color={palette.primary} />
                  <Text style={s.copyText}>Copy</Text>
                </PressableScale>

                <View style={s.stats}>
                  <View style={s.stat}>
                    <Text style={s.statValue}>{c.redemptionCount}</Text>
                    <Text style={s.statKey}>
                      {c.maxRedemptions ? `of ${c.maxRedemptions} uses` : 'uses'}
                    </Text>
                  </View>
                  <View style={s.stat}>
                    <Text style={s.statValue}>{money(fromMinor(c.revenueMinor))}</Text>
                    <Text style={s.statKey}>driven</Text>
                  </View>
                  {c.discountBps != null ? (
                    <View style={s.stat}>
                      <Text style={s.statValue}>{percentFromBps(c.discountBps)}</Text>
                      <Text style={s.statKey}>buyer saves</Text>
                    </View>
                  ) : null}
                </View>

                <Text style={s.meta}>
                  Issued {shortDate(c.createdAt)}
                  {c.expiresAt ? ` · expires ${shortDate(c.expiresAt)}` : ''}
                </Text>
              </View>
            );
          })
        )}

        {/* The thing a creator is most likely to get wrong, said once, at the
            bottom, where it does not shout over the numbers. */}
        <Text style={s.footnote}>
          A sale is counted when the brand&apos;s checkout reports it, not when someone taps your
          link. If a buyer forgets to type your code, it does not reach you — which is why the code
          is worth saying out loud rather than only putting on screen.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  whenLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  whenText: { color: palette.primary, fontSize: 13.5, fontWeight: '700' },
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  hero: { padding: spacing.xl, borderRadius: radius.lg, backgroundColor: palette.surface },
  heroLabel: { color: palette.textMuted, fontSize: 13 },
  heroValue: { color: palette.text, fontSize: 32, fontWeight: '700', marginTop: 4,
               fontVariant: ['tabular-nums'] },
  heroNote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: 6 },
  states: { borderRadius: radius.lg, backgroundColor: palette.surface, overflow: 'hidden' },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md,
              minHeight: 62 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  stateLabel: { color: palette.text, fontSize: 14, fontWeight: '600' },
  stateWhy: { color: palette.textMuted, fontSize: 12, marginTop: 2, lineHeight: 17 },
  stateValue: { color: palette.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.xl, marginBottom: spacing.xs },
  codeCard: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface,
              gap: spacing.sm },
  codeTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  campaign: { color: palette.textMuted, fontSize: 12.5 },
  codeText: { color: palette.text, fontSize: 22, fontWeight: '800', letterSpacing: 1.5, marginTop: 2,
              ...Platform.select({ web: { fontFamily: 'ui-monospace, monospace' }, default: {} }) },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill },
  badgeText: { fontSize: 11, fontWeight: '800' },
  copy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
          minHeight: 44, borderRadius: radius.md, backgroundColor: alpha(palette.primary, 0.12) },
  copyText: { color: palette.primary, fontSize: 14, fontWeight: '700' },
  stats: { flexDirection: 'row', gap: spacing.lg, paddingTop: spacing.sm,
           borderTopWidth: 1, borderTopColor: palette.border },
  stat: { minWidth: 72 },
  statValue: { color: palette.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statKey: { color: palette.textMuted, fontSize: 11.5, marginTop: 1 },
  meta: { color: palette.textDim, fontSize: 11.5 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
  },
  linkTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  linkBody: { color: palette.textDim, fontSize: 13, lineHeight: 18, marginTop: 2 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.xl },
});
