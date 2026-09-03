import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { fromMinor, money, percentFromBps } from '@/lib/money';

/**
 * What a brand pays a creator per sale, and the pool it comes out of.
 *
 * The rate is entered as a percentage because that is what a brand
 * negotiates in, and converted to basis points before it leaves this screen
 * — the server never sees a percentage, and this is the only place the two
 * meet.
 *
 * The ceiling is shown beside the rate rather than on another screen: a
 * rate with no limit behind it is an open-ended bill, and that is the thing
 * a brand should see while setting one.
 *
 * It is a ceiling and not money set aside, and the screen says so out loud.
 * A brand reading a pool figure will assume the money is held unless told
 * otherwise — this screen called it "funded" first, which was exactly that
 * assumption written down as fact.
 */

type Terms = {
  commissionBps: number;
  attributionWindowDays: number;
  holdDays: number;
  committedPoolMinor: number;
  accruedMinor: number;
  releasedMinor: number;
  overrides: { creatorId: string; commissionBps: number; reason: string }[];
};

/** Percent in, basis points out. Parsed rather than multiplied by a float. */
function toBps(percent: string): number | null {
  const t = percent.trim();
  if (!/^\d*\.?\d*$/.test(t) || t === '' || t === '.') return null;
  const [whole, frac = ''] = t.split('.');
  if (frac.length > 2) return null;
  const bps = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  return bps >= 0 && bps <= 10_000 ? bps : null;
}

export default function AffiliateTermsScreen() {
  const { campaignId } = useLocalSearchParams<{ campaignId?: string }>();
  const [terms, setTerms] = useState<Terms | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'none' | 'failed'>('loading');

  const [percent, setPercent] = useState('');
  const [windowDays, setWindowDays] = useState('30');
  const [holdDays, setHoldDays] = useState('14');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!campaignId) return;
    setState('loading');
    try {
      const t = (await api.getAffiliateTerms(campaignId)) as Terms;
      setTerms(t);
      setPercent(String(t.commissionBps / 100));
      setWindowDays(String(t.attributionWindowDays));
      setHoldDays(String(t.holdDays));
      setState('ok');
    } catch (e) {
      // A campaign with no terms yet is the normal first visit, not a failure.
      setState(e instanceof Error && /no affiliate terms/i.test(e.message) ? 'none' : 'failed');
    }
  }, [campaignId]);

  useEffect(() => { load(); }, [load]);

  const bps = toBps(percent);

  const save = async () => {
    if (!campaignId || bps === null) return;
    setSaving(true);
    try {
      await api.setAffiliateTerms(campaignId, {
        commissionBps: bps,
        attributionWindowDays: Number(windowDays) || 30,
        holdDays: Number(holdDays) || 14,
      });
      showToast('success', 'Terms saved', `Creators earn ${percentFromBps(bps)} of each sale.`);
      load();
    } catch (e) {
      showToast('error', 'Not saved', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setSaving(false);
    }
  };

  if (!campaignId) {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Commission" />
        <View style={s.body}>
          <View style={s.card}>
            <Text style={s.cardBody}>Open this from a campaign.</Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (state === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Commission" />
        <Loading label="Loading the commission terms" />
      </SafeAreaView>
    );
  }

  const committed = terms?.committedPoolMinor ?? 0;
  const claimed = (terms?.accruedMinor ?? 0) + (terms?.releasedMinor ?? 0);
  const left = Math.max(0, committed - claimed);

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Commission" />
      <ScrollView
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={palette.textDim} />}>

        {state === 'failed' ? (
          <View style={s.card}>
            <Text style={s.cardBody}>The terms did not load. Nothing below reflects them.</Text>
          </View>
        ) : null}

        {state === 'ok' ? (
          <View style={[s.pool, left === 0 && s.poolEmpty]}>
            <Text style={s.poolLabel}>
              {left === 0 ? 'No commission left to commit' : 'Still committable'}
            </Text>
            <Text style={s.poolValue}>{money(fromMinor(left))}</Text>
            <Text style={s.poolNote}>
              {committed === 0
                ? 'No ceiling set yet, so nothing accrues. Sales are still recorded, and no creator is told they are owed anything.'
                : `${money(fromMinor(committed))} committed · ${money(fromMinor(terms?.accruedMinor ?? 0))} owed and unpaid · ${money(fromMinor(terms?.releasedMinor ?? 0))} paid.`}
            </Text>
            {/* Said plainly rather than left to be inferred from the word
                "committed". A brand reading a pool figure will assume it is
                money set aside unless told otherwise, and it is not. */}
            <Text style={s.poolCaveat}>
              This is a ceiling, not money set aside. It caps what creators can be owed; each
              commission is paid through escrow when it is released.
            </Text>
          </View>
        ) : (
          <View style={s.card}>
            <Text style={s.cardTitle}>No commission set</Text>
            <Text style={s.cardBody}>
              Set a rate below. Until a ceiling is set, sales are recorded and nobody is told they
              are owed anything.
            </Text>
          </View>
        )}

        <Text style={s.label}>Creators earn</Text>
        <View style={s.rateRow}>
          <TextInput
            style={[s.input, s.rateInput]}
            value={percent}
            onChangeText={setPercent}
            keyboardType="decimal-pad"
            placeholder="10"
            placeholderTextColor={palette.textGhost}
            accessibilityLabel="Commission percentage of each sale"
          />
          <Text style={s.suffix}>% of each sale</Text>
        </View>
        {percent.trim() !== '' && bps === null ? (
          <Text style={s.error}>Enter a percentage between 0 and 100, to at most two decimals.</Text>
        ) : bps !== null ? (
          <Text style={s.hint}>
            A ₹2,000 sale pays {money(fromMinor(Math.floor((200_000 * bps) / 10_000)))}.
          </Text>
        ) : null}

        <Text style={s.label}>A sale counts for</Text>
        <View style={s.rateRow}>
          <TextInput
            style={[s.input, s.rateInput]}
            value={windowDays}
            onChangeText={setWindowDays}
            keyboardType="number-pad"
            accessibilityLabel="Attribution window in days"
          />
          <Text style={s.suffix}>days after the code is issued</Text>
        </View>

        <Text style={s.label}>Held before it can be paid</Text>
        <View style={s.rateRow}>
          <TextInput
            style={[s.input, s.rateInput]}
            value={holdDays}
            onChangeText={setHoldDays}
            keyboardType="number-pad"
            accessibilityLabel="Hold period in days before a commission is payable"
          />
          <Text style={s.suffix}>days, your refund window</Text>
        </View>
        <Text style={s.hint}>
          Paying on the day a sale lands means clawing it back from a creator who has already spent
          it. This is how long you get to change your mind.
        </Text>

        <PressableScale
          style={[s.primary, (bps === null || saving) && s.primaryOff]}
          disabled={bps === null || saving}
          accessibilityRole="button"
          accessibilityLabel={bps === null ? 'Save — enter a valid percentage first' : 'Save these terms'}
          onPress={save}>
          <Text style={s.primaryText}>{saving ? 'Saving…' : 'Save terms'}</Text>
        </PressableScale>

        {terms?.overrides?.length ? (
          <>
            <Text style={s.section}>Negotiated rates</Text>
            {terms.overrides.map((o) => (
              <View key={o.creatorId} style={s.override}>
                <Text style={s.overrideRate}>{percentFromBps(o.commissionBps)}</Text>
                <Text style={s.overrideReason}>{o.reason || 'No reason recorded.'}</Text>
              </View>
            ))}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2 },
  pool: { padding: spacing.xl, borderRadius: radius.lg, backgroundColor: palette.surface },
  poolEmpty: { borderWidth: 1, borderColor: alpha(palette.amber, 0.4) },
  poolLabel: { color: palette.textMuted, fontSize: 13 },
  poolValue: { color: palette.text, fontSize: 28, fontWeight: '700', marginTop: 4,
               fontVariant: ['tabular-nums'] },
  poolNote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: 6 },
  poolCaveat: { color: palette.textDim, fontSize: 12, lineHeight: 18, marginTop: spacing.sm },
  label: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.5,
           textTransform: 'uppercase', marginTop: spacing.xl, marginBottom: spacing.xs },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  input: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md,
           paddingHorizontal: spacing.md, minHeight: 52, color: palette.text, fontSize: 17 },
  rateInput: { width: 110, fontWeight: '700', fontVariant: ['tabular-nums'] },
  suffix: { color: palette.textMuted, fontSize: 14, flex: 1 },
  hint: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.sm },
  error: { color: palette.danger, fontSize: 12.5, marginTop: spacing.sm },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.xl, marginBottom: spacing.xs },
  override: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', padding: spacing.md,
              borderRadius: radius.md, backgroundColor: palette.surface, marginBottom: spacing.xs },
  overrideRate: { color: palette.primary, fontSize: 15, fontWeight: '800', minWidth: 56 },
  overrideReason: { color: palette.textMuted, fontSize: 13, flex: 1, lineHeight: 18 },
  primary: { minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
             backgroundColor: palette.primary, marginTop: spacing.xl },
  primaryOff: { backgroundColor: palette.surfaceHigh },
  primaryText: { color: palette.onPrimary, fontWeight: '700', fontSize: 15 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
});
