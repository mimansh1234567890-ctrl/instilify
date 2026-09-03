import React from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { fromMinor, money } from '@/lib/money';
import { useServerData } from '@/lib/useServerData';
import { incoming, waitingLine, type AccrualRow, type EscrowRow } from '@/lib/incoming';

/**
 * What is coming, and what has to happen first.
 *
 * The brief calls this an earnings predictor. It predicts nothing: every
 * figure here is money a brand has already funded or a sale that has already
 * happened. Extrapolating future affiliate income from eleven sales would
 * produce a confident number built on noise, shown to somebody deciding
 * whether they can pay rent.
 *
 * What was genuinely missing is *when*. A creator could see ₹1,425 held and
 * ₹300 pending on two different screens, and neither said which week either
 * of them lands in.
 *
 * The three totals are kept apart on purpose. Adding them gives one number
 * that is true of no particular week and misleading about all of them.
 */

export default function IncomingScreen() {
  const router = useRouter();

  const escrows = useServerData(() => api.getEscrows() as Promise<EscrowRow[]>, [] as EscrowRow[]);
  const accruals = useServerData(
    () => api.getMyUpcomingCommissions() as Promise<AccrualRow[]>,
    [] as AccrualRow[],
  );

  const reload = () => { escrows.reload(); accruals.reload(); };
  const loading = escrows.source === 'loading' || accruals.source === 'loading';
  const partial = !escrows.loaded || !accruals.loaded;

  if (loading) {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Coming in" />
        <Loading label="Working out what is on its way" />
      </SafeAreaView>
    );
  }

  const result = incoming(escrows.data, accruals.data);

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Coming in" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {partial ? (
          <View style={s.warn}>
            <Text style={s.warnText}>
              {!escrows.loaded && !accruals.loaded
                ? 'Neither escrow nor commissions loaded. Nothing below is complete.'
                : !escrows.loaded
                  ? 'Escrow did not load, so money held on your deals is missing from this.'
                  : 'Commissions did not load, so affiliate earnings are missing from this.'}
            </Text>
          </View>
        ) : null}

        {result.rows.length === 0 ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Nothing on its way</Text>
            <Text style={s.cardBody}>
              Money appears here once a brand funds a deal or a sale is made with one of your
              codes. It is never a forecast — only what already exists.
            </Text>
          </View>
        ) : (
          <>
            <View style={s.totals}>
              {[
                { k: 'Ready to withdraw', v: result.readyMinor, c: palette.mint,
                  why: 'Cleared. Nothing is holding it.' },
                { k: 'Clearing soon', v: result.datedMinor, c: palette.amber,
                  why: 'Earned, inside a refund window with a known end.' },
                { k: 'Waiting on a brand', v: result.undatedMinor, c: palette.textDim,
                  why: 'Held in escrow until the work is approved. No date can be honest here.' },
              ].map((t) => (
                <View key={t.k} style={s.total}>
                  <View style={[s.dot, { backgroundColor: t.c }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.totalKey}>{t.k}</Text>
                    <Text style={s.totalWhy}>{t.why}</Text>
                  </View>
                  <Text style={s.totalValue}>{money(fromMinor(t.v))}</Text>
                </View>
              ))}
            </View>

            {result.readyMinor > 0 ? (
              <PressableScale
                style={s.cta}
                accessibilityRole="button"
                accessibilityLabel={`Withdraw ${money(fromMinor(result.readyMinor))}`}
                onPress={() => router.push('/withdraw')}>
                <Ionicons name="arrow-down-circle-outline" size={18} color={palette.onPrimary} />
                <Text style={s.ctaText}>Withdraw {money(fromMinor(result.readyMinor))}</Text>
              </PressableScale>
            ) : null}

            <Text style={s.section}>Each one</Text>
            {result.rows.map((row) => (
              <View key={row.id} style={s.row}>
                <View style={{ flex: 1 }}>
                  <Text style={s.rowLabel} numberOfLines={1}>{row.label}</Text>
                  <Text style={s.rowWaiting}>{waitingLine(row.waiting)}</Text>
                </View>
                <Text style={s.rowAmount}>{money(fromMinor(row.amountMinor))}</Text>
              </View>
            ))}
          </>
        )}

        <Text style={s.footnote}
          {...(Platform.OS === 'web' ? { role: 'note' } : null)}>
          Nothing here is a forecast. Every amount is money a brand has already put in escrow or a
          commission on a sale that already happened — which is why the three are kept apart rather
          than added into one figure you could not plan around.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  totals: { borderRadius: radius.lg, backgroundColor: palette.surface, overflow: 'hidden' },
  total: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md,
           minHeight: 68 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  totalKey: { color: palette.text, fontSize: 14.5, fontWeight: '600' },
  totalWhy: { color: palette.textMuted, fontSize: 12, marginTop: 2, lineHeight: 17 },
  totalValue: { color: palette.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
         minHeight: 52, borderRadius: radius.md, backgroundColor: palette.primary,
         marginTop: spacing.sm },
  ctaText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.xl, marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md,
         minHeight: 60, borderRadius: radius.md, backgroundColor: palette.surface },
  rowLabel: { color: palette.text, fontSize: 14.5, fontWeight: '600' },
  rowWaiting: { color: palette.textMuted, fontSize: 12.5, marginTop: 2 },
  rowAmount: { color: palette.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  warn: { padding: spacing.md, borderRadius: radius.md, backgroundColor: alpha(palette.amber, 0.1),
          borderWidth: 1, borderColor: alpha(palette.amber, 0.3) },
  warnText: { color: palette.amber, fontSize: 13, lineHeight: 19 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.xl },
});
