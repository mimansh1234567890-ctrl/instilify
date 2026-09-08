import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { Loading } from '@/components/Loading';
import { Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { showToast } from '@/components/Toast';
import { alpha, figure, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { api, type CommissionsOwed } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { fromMinor, money } from '@/lib/money';

/**
 * Affiliate commissions this brand owes, and the way to close them.
 *
 * ── What was missing ───────────────────────────────────────────────────
 *
 * `CommissionStatus.RELEASED` is documented as "the money moved through
 * escrow" and nothing ever wrote it. A commission became CONFIRMED — payable —
 * and stayed there permanently. A creator could watch it become payable and
 * never be paid.
 *
 * ── Two steps, and the screen says so ──────────────────────────────────
 *
 * Settling here moves no money. The brand funds and releases an escrow to the
 * creator the ordinary way; this records which commissions that release paid
 * off. A screen that implied one button paid somebody would be the worse
 * version of the same bug.
 */
export default function CommissionsOwedScreen() {
  const [rows, setRows] = useState<CommissionsOwed[] | null>(null);
  const [escrows, setEscrows] = useState<any[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = React.useCallback(() => {
    api.affiliatePayoutsDue().then(setRows).catch(() => setRows([]));
    // The escrows this brand has released, which is what a settlement is
    // recorded against.
    api.getEscrows().then((e: any) => setEscrows(Array.isArray(e) ? e : (e?.escrows ?? []))).catch(() => setEscrows([]));
  }, []);
  useFocusEffect(load);

  /** A released escrow to this creator on this campaign, if there is one. */
  const releasedEscrowFor = (row: CommissionsOwed) =>
    escrows.find(
      (e: any) =>
        e.creatorId === row.creator.id &&
        e.campaignId === row.campaign.id &&
        (e.status === 'RELEASED' || e.status === 'PARTIAL_RELEASE'),
    );

  const settle = async (row: CommissionsOwed) => {
    const escrow = releasedEscrowFor(row);
    if (!escrow) return;

    const key = `${row.creator.id}:${row.campaign.id}`;
    setBusy(key);
    try {
      const res = await api.settleAffiliatePayout(escrow.id, row.creator.id);
      load();
      showToast(
        'success',
        `${res.settled} commission${res.settled === 1 ? '' : 's'} closed`,
        res.note ?? `${money(fromMinor(Number(res.settledMinor)))} recorded as paid.`,
      );
    } catch (err) {
      // The server's sentence: it explains what has to happen first, which a
      // generic failure would not.
      showToast('error', 'Could not settle', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Commissions owed" />

      <ScrollView contentContainerStyle={s.content}>
        {rows === null ? (
          <Loading color={palette.textDim} style={{ marginVertical: spacing.xl }} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon="checkmark-circle-outline"
            title="Nothing owed"
            subtitle="Commissions appear here once a sale clears its refund window."
          />
        ) : (
          <>
            <View style={s.notice}>
              <Ionicons name="information-circle-outline" size={16} color={palette.textDim} />
              <Text style={s.noticeText}>
                Pay a creator by funding and releasing an escrow to them, as with any deal — the
                platform fee and withholdings are taken there. Settling here records which
                commissions that release paid off. It moves no money on its own.
              </Text>
            </View>

            {rows.map((row) => {
              const key = `${row.creator.id}:${row.campaign.id}`;
              const escrow = releasedEscrowFor(row);
              return (
                <Sheet key={key} style={s.card}>
                  <View style={s.head}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.creator}>{row.creator.name}</Text>
                      <Text style={s.campaign}>{row.campaign.title}</Text>
                    </View>
                    <Text style={[s.amount, figure]}>{money(fromMinor(Number(row.totalMinor)))}</Text>
                  </View>

                  <Text style={s.meta}>
                    {row.count} commission{row.count === 1 ? '' : 's'}
                    {row.oldestPayableAt ? ` · oldest payable ${shortDate(row.oldestPayableAt)}` : ''}
                  </Text>

                  {escrow ? (
                    <PressableScale
                      onPress={() => settle(row)}
                      disabled={busy === key}
                      style={[s.btn, s.settleBtn]}
                      accessibilityRole="button"
                      accessibilityLabel={`Record the released escrow as paying ${row.creator.name}'s commissions`}
                    >
                      <Text style={s.settleText}>
                        {busy === key ? 'Recording…' : 'Mark paid by the released escrow'}
                      </Text>
                    </PressableScale>
                  ) : (
                    // Not a disabled button. There is a thing to do first, and
                    // saying what it is beats greying out a control.
                    <Text style={s.blocked}>
                      No released escrow to this creator on this campaign yet. Fund one and release
                      it, then come back.
                    </Text>
                  )}
                </Sheet>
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
  // Sheet owns the surface; this is padding and rhythm.
  card: { padding: spacing.lg, gap: 4, marginBottom: spacing.md },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  creator: { color: onPaper.primary, fontSize: 16, fontWeight: '700' },
  campaign: { color: onPaper.secondary, fontSize: 13, marginTop: 2 },
  // Ink. What an agency owes a creator is a fact, not good news — and mint
  // said 'good' on a number that is a liability.
  amount: { color: onPaper.primary, fontSize: 18, fontWeight: '800' },
  meta: { color: onPaper.secondary, fontSize: 12, marginTop: 3 },
  btn: { minHeight: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  // The stamp: solid ink on paper. Recording a settlement is the one thing
  // this screen exists to do.
  settleBtn: { backgroundColor: identity.ink, borderRadius: 3 },
  settleText: { color: identity.paper, fontSize: 14, fontWeight: '700' },
  blocked: { color: onPaper.secondary, fontSize: 12, lineHeight: 17, marginTop: spacing.sm },
});
