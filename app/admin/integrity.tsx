import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { fullDate } from '@/lib/dates';
import { useServerData } from '@/lib/useServerData';

/**
 * The two checks that answer different questions, shown together because
 * neither is sufficient alone.
 *
 * Integrity asks whether the money is in the right accounts — a ledger can
 * balance perfectly with a creator's earnings credited to the wrong escrow.
 * Restore-check asks whether the secrets in the database still decrypt, which
 * is the thing a restored backup silently gets wrong.
 *
 * The restore endpoint states its own limits in `alsoRun`. That line is shown,
 * not summarised: a pass here is easy to over-read.
 */

type Integrity = {
  healthy: boolean;
  checkedAt: string;
  global: { balanced: boolean; difference: string };
  counts: { critical: number; warning: number };
  violations: { severity?: string; kind?: string; detail?: string; message?: string }[];
};

type Restore = {
  ok: boolean;
  problems: string[];
  counts: Record<string, number>;
  twoFactor: { enrolled: number; decryptable: number; undecryptable: number; note?: string };
  alsoRun: string;
};

export default function AdminIntegrity() {
  const integrity = useServerData(() => api.opsIntegrity() as Promise<Integrity>, null as Integrity | null);
  const restore = useServerData(() => api.opsRestoreCheck() as Promise<Restore>, null as Restore | null);

  const reload = () => { integrity.reload(); restore.reload(); };

  if (integrity.source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Integrity & restore" />
        <Loading label="Running the money invariants" />
      </SafeAreaView>
    );
  }

  const i = integrity.data;
  const r = restore.data;

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Integrity & restore" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        <Text style={s.section}>Money invariants</Text>
        {!integrity.loaded ? (
          <View style={s.card}>
            <Text style={s.cardBody}>
              {integrity.source === 'expired'
                ? 'Your session has expired. Sign in again.'
                : 'The check did not run. That is not a pass.'}
            </Text>
          </View>
        ) : (
          <>
            <View style={[s.verdict, { borderColor: i?.healthy ? alpha(palette.mint, 0.4) : palette.danger }]}>
              <Ionicons name={i?.healthy ? 'shield-checkmark' : 'warning'} size={20}
                        color={i?.healthy ? palette.mint : palette.danger} />
              <View style={s.verdictText}>
                <Text style={[s.verdictTitle, { color: i?.healthy ? palette.mint : palette.danger }]}>
                  {i?.healthy ? 'Every invariant holds' : `${i?.counts?.critical ?? 0} critical, ${i?.counts?.warning ?? 0} warning`}
                </Text>
                <Text style={s.verdictSub}>
                  Checked {i?.checkedAt ? fullDate(i.checkedAt) : 'just now'}. The ledger{' '}
                  {i?.global?.balanced ? 'balances' : `is out by ${i?.global?.difference} paise`}.
                </Text>
              </View>
            </View>
            {(i?.violations ?? []).map((v, n) => (
              <View key={n} style={s.violation}>
                <Text style={s.violationKind}>{v.severity ?? 'violation'} · {v.kind ?? 'unnamed'}</Text>
                <Text style={s.violationDetail}>{v.detail ?? v.message ?? 'No detail recorded.'}</Text>
              </View>
            ))}
            <Text style={s.note}>
              This moves nothing. It reads the ledger and reports what does not add up; every run is
              audited.
            </Text>
          </>
        )}

        <Text style={s.section}>Restore check</Text>
        {!restore.loaded ? (
          <View style={s.card}>
            <Text style={s.cardBody}>The restore check did not run.</Text>
          </View>
        ) : (
          <>
            <View style={[s.verdict, { borderColor: r?.ok ? alpha(palette.mint, 0.4) : palette.danger }]}>
              <Ionicons name={r?.ok ? 'lock-open' : 'lock-closed'} size={20}
                        color={r?.ok ? palette.mint : palette.danger} />
              <View style={s.verdictText}>
                <Text style={[s.verdictTitle, { color: r?.ok ? palette.mint : palette.danger }]}>
                  {r?.ok ? 'Secrets decrypt' : `${r?.problems?.length ?? 0} could not be read`}
                </Text>
                <Text style={s.verdictSub}>{r?.twoFactor?.note ?? `${r?.twoFactor?.decryptable ?? 0} of ${r?.twoFactor?.enrolled ?? 0} two-factor enrolments readable.`}</Text>
              </View>
            </View>
            {(r?.problems ?? []).map((p, n) => (
              <View key={n} style={s.violation}><Text style={s.violationDetail}>{p}</Text></View>
            ))}
            <View style={s.counts}>
              {Object.entries(r?.counts ?? {}).map(([k, v]) => (
                <View key={k} style={s.countChip}>
                  <Text style={s.countN}>{v}</Text>
                  <Text style={s.countK}>{k}</Text>
                </View>
              ))}
            </View>
            {/* The endpoint states its own limits. Shown, not paraphrased. */}
            <Text style={s.note}>{r?.alsoRun}</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.xs },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.lg, marginBottom: spacing.xs },
  verdict: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg,
             backgroundColor: palette.surface, borderWidth: 1 },
  verdictText: { flex: 1 },
  verdictTitle: { fontSize: 15, fontWeight: '700' },
  verdictSub: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  violation: { padding: spacing.md, borderRadius: radius.md, backgroundColor: alpha(palette.danger, 0.08),
               borderWidth: 1, borderColor: alpha(palette.danger, 0.25), marginTop: spacing.xs },
  violationKind: { color: palette.danger, fontSize: 11.5, fontWeight: '800', textTransform: 'uppercase',
                   letterSpacing: 0.5 },
  violationDetail: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: 2 },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  countChip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md,
               backgroundColor: palette.surface, alignItems: 'center', minWidth: 84 },
  countN: { color: palette.text, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  countK: { color: palette.textMuted, fontSize: 11.5, marginTop: 1 },
  note: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.sm },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20 },
});
