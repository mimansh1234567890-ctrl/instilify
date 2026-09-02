import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { Toggle } from '@/components/Toggle';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { fullDate } from '@/lib/dates';
import { useServerData } from '@/lib/useServerData';
import { useStaff } from '@/lib/useStaff';

/**
 * What can be paused.
 *
 * These stop new activity. They do not touch money already held, and they are
 * not an authorisation boundary — a paused switch is a closed door, not a
 * locked one, and the copy says so rather than letting an operator believe
 * they have contained something they have not.
 *
 * Ordered by how much damage pausing does. Funding first because it is the
 * safest: it blocks new exposure without stranding anyone. Payouts last
 * because pausing it leaves creators holding balances they cannot withdraw.
 */

type SwitchRow = { key: string; describes: string; paused: boolean; changedAt: string | null };

/** What pausing this one actually costs, in the terms an operator needs. */
const COST: Record<string, string> = {
  escrow_funding: 'Safest to pause. Blocks new exposure; money already held is untouched.',
  registration: 'Nobody new can sign up. Existing accounts are unaffected.',
  payouts: 'Worst to pause. Creators keep earning and cannot withdraw — balances strand.',
};

export default function AdminSwitches() {
  const { canOperate } = useStaff();
  const [saving, setSaving] = useState<string | null>(null);
  const { data, source, loaded, reload } = useServerData(
    () => api.opsSwitches() as Promise<SwitchRow[]>,
    [] as SwitchRow[],
  );

  const flip = async (row: SwitchRow, next: boolean) => {
    setSaving(row.key);
    try {
      await api.opsSetSwitch(row.key, next);
      showToast(
        next ? 'info' : 'success',
        next ? 'Paused' : 'Resumed',
        'Takes effect within about five seconds across instances.',
      );
      reload();
    } catch (e) {
      showToast('error', 'Not changed', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setSaving(null);
    }
  };

  if (source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Switches" />
        <Loading label="Loading the switches" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Switches" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {!loaded ? (
          <View style={s.card}>
            <Text style={s.cardBody}>
              {source === 'expired'
                ? 'Your session has expired. Sign in again.'
                : 'Could not load the switches. Nothing below reflects the live state.'}
            </Text>
          </View>
        ) : (
          <>
            {data.map((row) => (
              <View key={row.key} style={[s.row, row.paused && s.rowPaused]}>
                <View style={s.rowText}>
                  <Text style={s.rowLabel}>{row.describes}</Text>
                  <Text style={s.rowHint}>{COST[row.key] ?? 'No note recorded for this switch.'}</Text>
                  <Text style={s.rowState}>
                    {row.paused ? 'Paused' : 'Running'}
                    {row.changedAt ? ` · changed ${fullDate(row.changedAt)}` : ' · never changed'}
                  </Text>
                </View>
                <Toggle
                  label={`Pause ${row.describes.toLowerCase()}`}
                  value={row.paused}
                  disabled={!canOperate || saving === row.key}
                  onValueChange={(next) => flip(row, next)}
                />
              </View>
            ))}
            <Text style={s.footnote}>
              A pause stops new activity within about five seconds. It does not release, refund or
              hold anything that is already in flight, and it is not a security control — treat it
              as a way to stop the bleeding while you fix something, not as containment.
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg,
         borderRadius: radius.lg, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  rowPaused: { borderColor: alpha(palette.amber, 0.4), backgroundColor: alpha(palette.amber, 0.06) },
  rowText: { flex: 1 },
  rowLabel: { color: palette.text, fontSize: 15, fontWeight: '600' },
  rowHint: { color: palette.textMuted, fontSize: 12.5, marginTop: 3, lineHeight: 18 },
  rowState: { color: palette.textDim, fontSize: 11.5, marginTop: 6, fontWeight: '600' },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.lg },
});
