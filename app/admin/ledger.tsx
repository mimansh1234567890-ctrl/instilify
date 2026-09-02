import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { fromMinor, money, percentFromBps } from '@/lib/money';

/**
 * The platform's own position, and what it has earned.
 *
 * Two endpoints on one screen because the second only means anything beside
 * the first: revenue derived from ledger postings is worth nothing if the
 * ledger does not balance, so that answer sits at the top and does not scroll
 * away.
 */

type Ledger = {
  balanced: boolean;
  difference: string;
  platform: { type: string; currency: string; balance: string }[];
  userAccounts: number;
};

type Revenue = {
  window: { from: string | null; to: string | null };
  currencies: {
    currency: string;
    grossPlatformFees: string;
    recognisedPlatformRevenue: string;
    reversedPlatformFees: string;
    reservedPlatformFees: string;
    dealsContributing: number;
    /** Sentences, not numbers, when settlement fees have not been recorded. */
    providerFees: string;
    netPlatformRevenue: string;
  }[];
  feeRatesObserved: number[];
  derivedFrom: string;
};

/** What each platform account means, in the terms an operator thinks in. */
const ACCOUNTS: Record<string, string> = {
  ESCROW_HELD: 'Brand money held against live deals. Owed out, not earned.',
  PLATFORM_FEE: 'Fees taken from released deals.',
  PLATFORM_CASH: 'The platform’s own cash position across every posting.',
  USER_AVAILABLE: 'Sum of creator balances waiting to be withdrawn.',
  USER_PENDING: 'Creator balances reserved against a payout in flight.',
};

/** A paise string that may be negative, shown as rupees. */
const rupees = (minor: string) => money(fromMinor(Number(minor)));

export default function AdminLedger() {
  const ledger = useServerData(() => api.opsLedger() as Promise<Ledger>, null as Ledger | null);
  const revenue = useServerData(() => api.opsRevenue() as Promise<Revenue>, null as Revenue | null);

  const reload = () => { ledger.reload(); revenue.reload(); };

  if (ledger.source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Financial ledger" />
        <Loading label="Loading the platform ledger" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Financial ledger" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {!ledger.loaded ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Nothing loaded</Text>
            <Text style={s.cardBody}>
              {ledger.source === 'expired'
                ? 'Your session has expired. Sign in again.'
                : 'Could not reach the server. A blank ledger is not a balanced one.'}
            </Text>
          </View>
        ) : (
          <>
            <View style={[s.verdict, { borderColor: ledger.data?.balanced ? alpha(palette.mint, 0.4) : palette.danger }]}>
              <Text style={[s.verdictTitle, { color: ledger.data?.balanced ? palette.mint : palette.danger }]}>
                {ledger.data?.balanced ? 'Balanced' : 'Not balanced'}
              </Text>
              <Text style={s.verdictSub}>
                {ledger.data?.balanced
                  ? 'Every posting has its counterpart. Balance alone does not prove the money is in the right accounts — the integrity check covers that.'
                  : `Postings differ by ${ledger.data?.difference} paise. Nothing else on this screen should be trusted until that is explained.`}
              </Text>
            </View>

            <Text style={s.section}>Platform accounts</Text>
            {(ledger.data?.platform ?? []).map((a) => (
              <View key={a.type + a.currency} style={s.row}>
                <View style={s.rowText}>
                  <Text style={s.rowLabel}>{a.type.replace(/_/g, ' ').toLowerCase()}</Text>
                  <Text style={s.rowHint}>{ACCOUNTS[a.type] ?? 'No description recorded for this account type.'}</Text>
                </View>
                <Text style={[s.amount, Number(a.balance) < 0 && { color: palette.textMuted }]}>
                  {rupees(a.balance)}
                </Text>
              </View>
            ))}
            <Text style={s.note}>
              {ledger.data?.userAccounts} creator and brand accounts sit alongside these. A negative
              platform cash position is normal: it is the mirror of what is held and owed elsewhere.
            </Text>

            <Text style={s.section}>Revenue</Text>
            {!revenue.loaded ? (
              <View style={s.card}>
                <Text style={s.cardBody}>
                  {revenue.source === 'loading' ? 'Loading revenue…' : 'Revenue did not load.'}
                </Text>
              </View>
            ) : (
              (revenue.data?.currencies ?? []).map((c) => (
                <View key={c.currency} style={s.revenueCard}>
                  <Text style={s.revenueCur}>{c.currency}</Text>
                  {[
                    ['Gross platform fees', rupees(c.grossPlatformFees)],
                    ['Recognised revenue', rupees(c.recognisedPlatformRevenue)],
                    ['Reversed', rupees(c.reversedPlatformFees)],
                    ['Reserved, not yet earned', rupees(c.reservedPlatformFees)],
                    ['Deals contributing', String(c.dealsContributing)],
                  ].map(([k, v]) => (
                    <View key={k} style={s.kv}>
                      <Text style={s.k}>{k}</Text>
                      <Text style={s.v}>{v}</Text>
                    </View>
                  ))}
                  {/* The server sends these two as sentences when settlement
                      fees are not recorded. Printed as it says them: turning
                      "not calculable" into a number would be the exact lie the
                      endpoint was written to avoid. */}
                  <View style={s.caveat}>
                    <Text style={s.caveatK}>Provider fees</Text>
                    <Text style={s.caveatV}>{c.providerFees}</Text>
                  </View>
                  <View style={s.caveat}>
                    <Text style={s.caveatK}>Net platform revenue</Text>
                    <Text style={s.caveatV}>{c.netPlatformRevenue}</Text>
                  </View>
                </View>
              ))
            )}
            {revenue.loaded ? (
              <Text style={s.note}>
                Derived from {revenue.data?.derivedFrom}. Fee rates observed:{' '}
                {(revenue.data?.feeRatesObserved ?? []).map(percentFromBps).join(', ') || 'none'}.
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  verdict: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, borderWidth: 1 },
  verdictTitle: { fontSize: 17, fontWeight: '700' },
  verdictSub: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: 4 },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.lg, marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md,
         borderRadius: radius.md, backgroundColor: palette.surface },
  rowText: { flex: 1 },
  rowLabel: { color: palette.text, fontSize: 14.5, fontWeight: '600', textTransform: 'capitalize' },
  rowHint: { color: palette.textMuted, fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  amount: { color: palette.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.sm },
  revenueCard: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, gap: spacing.xs },
  revenueCur: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, marginBottom: spacing.xs },
  kv: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 26 },
  k: { color: palette.textMuted, fontSize: 13.5, flex: 1 },
  v: { color: palette.text, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  caveat: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  caveatK: { color: palette.textDim, fontSize: 12, fontWeight: '700' },
  caveatV: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: 2 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
});
