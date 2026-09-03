import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { useStaff } from '@/lib/useStaff';

/**
 * Operations overview.
 *
 * `/ops/overview` answers one question — what is stuck — and every number it
 * returns is a count of something a person has to go and do. So the tiles are
 * links to the queue they describe, not decoration: a "3" nobody can tap is a
 * worse version of no number at all.
 */

type Overview = {
  ledger: { balanced: boolean; difference: string };
  needsAttention: Record<string, number>;
  scheduler: Record<string, number>;
  webhooks: Record<string, number>;
};

/** The order is severity, worst first, not the order the server happens to send. */
const ATTENTION: { key: string; label: string; hint: string; href?: string }[] = [
  { key: 'unknownRefunds', label: 'Refunds in an unknown state', hint: 'The provider never said yes or no', href: '/admin/queues' },
  { key: 'stuckPayouts', label: 'Payouts stuck', hint: 'A creator is waiting on money that has left escrow', href: '/admin/queues' },
  { key: 'openDisputes', label: 'Open disputes', hint: 'Escrow is frozen until each is resolved', href: '/admin/disputes' },
  { key: 'unsettledRefunds', label: 'Refunds unsettled', hint: 'Sent to the provider, not confirmed back', href: '/admin/queues' },
  { key: 'failedWebhooks', label: 'Webhooks failed', hint: 'Something the provider told us was not processed', href: '/admin/queues' },
  { key: 'ageingEscrows', label: 'Escrows ageing', hint: 'Funded long ago and still holding', href: '/admin/queues' },
  { key: 'deadTasks', label: 'Scheduled tasks dead', hint: 'Retried to exhaustion and given up on', href: '/admin/queues' },
  { key: 'unpaidCheckouts', label: 'Checkouts unpaid', hint: 'A brand started funding and did not finish', href: undefined },
];

export default function AdminOverview() {
  const router = useRouter();
  const { level } = useStaff();
  const { data, source, loaded, reload } = useServerData(
    () => api.opsOverview() as Promise<Overview>,
    null as Overview | null,
  );

  if (source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Operations" />
        <Loading label="Loading the operations overview" />
      </SafeAreaView>
    );
  }

  const attention = ATTENTION.map((a) => ({ ...a, count: data?.needsAttention?.[a.key] ?? 0 }));
  const waiting = attention.filter((a) => a.count > 0);
  const clear = attention.filter((a) => a.count === 0);

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Operations" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {!loaded ? (
          /* The same rule the creator dashboard now follows: a figure that did
             not come from the server is not shown as one. On this screen it
             matters more — a zero here reads as "nothing is stuck". */
          <View style={s.card}>
            <Text style={s.cardTitle}>Nothing loaded</Text>
            <Text style={s.cardBody}>
              {source === 'expired'
                ? 'Your session has expired. Sign in again to see the queues.'
                : 'Could not reach the server. This is not the same as nothing being stuck.'}
            </Text>
          </View>
        ) : (
          <>
            <View style={[s.ledger, { borderColor: data?.ledger?.balanced ? alpha(palette.mint, 0.4) : palette.danger }]}>
              <Ionicons
                name={data?.ledger?.balanced ? 'checkmark-circle' : 'alert-circle'}
                size={20}
                color={data?.ledger?.balanced ? palette.mint : palette.danger}
              />
              <View style={s.ledgerText}>
                <Text style={s.ledgerTitle}>
                  {data?.ledger?.balanced ? 'The ledger balances' : 'The ledger does not balance'}
                </Text>
                <Text style={s.ledgerSub}>
                  {data?.ledger?.balanced
                    ? 'Every posting has its counterpart. This does not check the invariants beyond that — run the integrity check for those.'
                    : `Difference of ${data?.ledger?.difference} paise. Stop and investigate before anything else on this screen.`}
                </Text>
              </View>
            </View>

            <Text style={s.section}>{waiting.length ? 'Waiting on someone' : 'Nothing is waiting'}</Text>
            {waiting.map((a) => (
              <PressableScale
                key={a.key}
                style={s.row}
                disabled={!a.href}
                accessibilityRole={a.href ? 'button' : undefined}
                accessibilityLabel={a.href ? `${a.label}: ${a.count}. Open the queue.` : undefined}
                onPress={a.href ? () => router.push(a.href as never) : undefined}>
                <View style={s.count}><Text style={s.countText}>{a.count}</Text></View>
                <View style={s.rowText}>
                  <Text style={s.rowLabel}>{a.label}</Text>
                  <Text style={s.rowHint}>{a.hint}</Text>
                </View>
                {a.href ? <Ionicons name="chevron-forward" size={18} color={palette.textDim} /> : null}
              </PressableScale>
            ))}

            {clear.length ? (
              <>
                <Text style={s.section}>Clear</Text>
                <View style={s.clearWrap}>
                  {clear.map((a) => (
                    <View key={a.key} style={s.clearChip}>
                      <Ionicons name="checkmark" size={12} color={palette.mint} />
                      <Text style={s.clearText}>{a.label}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            <Text style={s.section}>Elsewhere</Text>
            {[
              { href: '/admin/ledger', icon: 'library', label: 'Financial ledger', hint: 'Platform position by account, and revenue' },
              { href: '/admin/queues', icon: 'construct', label: 'Queues', hint: 'Stuck refunds and payouts, failed webhooks, ageing escrows' },
              { href: '/admin/disputes', icon: 'hammer', label: 'Dispute resolution', hint: 'Award what is held, and say why' },
              { href: '/admin/accounts', icon: 'people', label: 'Accounts', hint: 'Search, verify, suspend' },
              { href: '/admin/reports', icon: 'flag', label: 'Reports', hint: 'What people have reported, most urgent first' },
              { href: '/admin/health', icon: 'pulse', label: 'Marketplace health', hint: 'Fill rate, time to first match, activation — from rows, not a tracking script' },
              { href: '/admin/announce', icon: 'megaphone', label: 'Announcement', hint: 'One message to everyone who can sign in' },
              { href: '/admin/integrity', icon: 'shield-checkmark', label: 'Integrity & restore', hint: 'Money invariants, and whether secrets still decrypt' },
              { href: '/admin/switches', icon: 'toggle', label: 'Switches', hint: 'Pause funding, payouts or sign-ups' },
            ].map((l) => (
              <PressableScale
                key={l.href}
                style={s.row}
                accessibilityRole="button"
                accessibilityLabel={l.label}
                onPress={() => router.push(l.href as never)}>
                <View style={s.icon}><Ionicons name={l.icon as never} size={18} color={palette.primary} /></View>
                <View style={s.rowText}>
                  <Text style={s.rowLabel}>{l.label}</Text>
                  <Text style={s.rowHint}>{l.hint}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={palette.textDim} />
              </PressableScale>
            ))}

            <Text style={s.footnote}>
              Signed in with {level === 'SUPER_ADMIN' ? 'full operator access' : 'operator access'}.
              Nothing here moves money by hand — every action re-runs work the platform already
              does, and each one is recorded with the reason you give.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  ledger: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg,
            backgroundColor: palette.surface, borderWidth: 1, marginBottom: spacing.sm },
  ledgerText: { flex: 1 },
  ledgerTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  ledgerSub: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.lg, marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md,
         minHeight: 64, borderRadius: radius.md, backgroundColor: palette.surface },
  count: { minWidth: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
           backgroundColor: alpha(palette.amber, 0.15) },
  countText: { color: palette.amber, fontWeight: '800', fontSize: 15 },
  icon: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
          backgroundColor: alpha(palette.primary, 0.12) },
  rowText: { flex: 1 },
  rowLabel: { color: palette.text, fontSize: 15, fontWeight: '600' },
  rowHint: { color: palette.textMuted, fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  clearWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  clearChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm,
               paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.surface },
  clearText: { color: palette.textMuted, fontSize: 12 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.xl },
});
