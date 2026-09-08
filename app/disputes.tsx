import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Rule, Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { alpha, figure, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { useAuth } from '@/lib/auth';
import { useServerData } from '@/lib/useServerData';
import { fromMinor, money } from '@/lib/money';
import { showToast } from '@/components/Toast';
import { Loading } from '@/components/Loading';

/**
 * Disputes, which you could open and then never see again.
 *
 * The escrow screen files one and the API has had six routes since the module
 * landed, but there was no screen: after filing, the money was frozen and
 * neither party had anywhere to look. That is the worst possible place for a
 * dead end — somebody's payment is held and the product goes quiet.
 */

const statusConfig: Record<string, { label: string; color: string; icon: string }> = {
  OPEN: { label: 'Open', color: palette.amber, icon: 'alert-circle' },
  UNDER_REVIEW: { label: 'Under review', color: palette.blue, icon: 'eye' },
  ESCALATED: { label: 'Escalated', color: palette.danger, icon: 'trending-up' },
  RESOLVED_BRAND: { label: 'Resolved — brand', color: palette.mint, icon: 'checkmark-circle' },
  RESOLVED_CREATOR: { label: 'Resolved — creator', color: palette.mint, icon: 'checkmark-circle' },
  CLOSED: { label: 'Closed', color: palette.textDim, icon: 'lock-closed' },
};

/** The filer may withdraw while nobody has looked at it yet. */
const WITHDRAWABLE = 'OPEN';

export default function DisputesScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, any[]>>({});

  /**
   * The dispute's trail, fetched on demand.
   *
   * Resolution moves money, and the server records who did what inside the
   * same transaction as the change. In an argument that record *is* the
   * product's answer, so a party has to be able to read it.
   */
  const toggleHistory = async (id: string) => {
    if (openHistory === id) { setOpenHistory(null); return; }
    setOpenHistory(id);
    if (history[id]) return;
    try {
      const rows = (await api.getDisputeHistory(id)) as any[];
      setHistory((prev) => ({ ...prev, [id]: rows }));
    } catch {
      setHistory((prev) => ({ ...prev, [id]: [] }));
    }
  };

  const actionLabels: Record<string, string> = {
    'dispute.filed': 'Raised',
    'dispute.under_review': 'Picked up for review',
    'dispute.escalated': 'Escalated',
    'dispute.withdrawn': 'Withdrawn',
    'dispute.resolved': 'Resolved',
  };

  const { data: disputes, source, reload } = useServerData(
    () => api.getDisputes() as Promise<any[]>,
    [] as any[],
  );

  const withdraw = async (d: any) => {
    setBusyId(d.id);
    try {
      await api.setDisputeStatus(d.id, 'CLOSED');
      showToast('success', 'Dispute withdrawn', 'The escrow is available again.');
      reload();
    } catch (err) {
      showToast('error', 'Could not withdraw', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const list = disputes ?? [];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Disputes" />

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 40, gap: spacing.sm }}>
        {source === 'loading' && <Loading size="small" color={palette.textDim} />}

        {source !== 'loading' && list.length === 0 && (
          <View style={s.empty}>
            <Ionicons name="shield-checkmark-outline" size={44} color={palette.textGhost} />
            <Text style={s.emptyText}>No disputes.</Text>
            <Text style={s.emptySub}>
              If a deal goes wrong, raise one from the escrow and the money stays put until it is settled.
            </Text>
          </View>
        )}

        {list.map((d: any) => {
          const cfg = statusConfig[d.status] ?? statusConfig.OPEN;
          const iFiled = d.filedBy === user?.id;
          const other = iFiled ? d.target : d.filer;
          const resolved = d.status.startsWith('RESOLVED');
          return (
            <Sheet key={d.id} style={s.card}>
              <View style={s.cardHead}>
                <View style={{ flex: 1 }}>
                  <Text style={s.campaign}>{d.campaign?.title ?? 'Campaign'}</Text>
                  <Text style={s.parties}>
                    {iFiled ? 'You raised this against ' : 'Raised against you by '}
                    {other?.name ?? 'the other party'}
                  </Text>
                </View>
                {/*
                  A dispute is the one screen where the seal is not rationed —
                  every open row here IS the exception. Once resolved it stops
                  being one: the argument is over, the money has moved, and the
                  row becomes a record like any other. So open takes the seal
                  and resolved recedes, which is the opposite of how a status
                  pill usually behaves and the right way round for this list.
                */}
                <View style={s.badge}>
                  <Ionicons
                    name={cfg.icon as any}
                    size={12}
                    color={resolved ? onPaper.faint : identity.seal}
                  />
                  <Text
                    style={[
                      s.badgeText,
                      resolved
                        ? { color: onPaper.faint, fontWeight: '600' }
                        : { color: identity.seal, fontWeight: '800' },
                    ]}>
                    {cfg.label.toUpperCase()}
                  </Text>
                </View>
              </View>

              <Text style={s.reason}>{d.reason}</Text>

              {!!resolved && (
                <View style={s.outcome}>
                  <Rule strong style={s.outcomeRule} />
                  <Text style={s.outcomeLabel}>HOW IT WAS SETTLED</Text>
                  <Text style={[s.outcomeLine, figure]}>
                    {money(fromMinor(Number(d.amountCreator ?? 0)))} to the creator ·{' '}
                    {money(fromMinor(Number(d.amountBrand ?? 0)))} back to the brand
                  </Text>
                  {!!d.resolution && <Text style={s.outcomeWhy}>{d.resolution}</Text>}
                </View>
              )}

              <PressableScale onPress={() => toggleHistory(d.id)} style={s.historyToggle}>
                <Ionicons
                  name={openHistory === d.id ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={onPaper.secondary}
                />
                <Text style={s.historyToggleText}>History</Text>
              </PressableScale>

              {openHistory === d.id && (
                <View style={s.historyBox}>
                  {(history[d.id] ?? []).length === 0 && (
                    <Text style={s.historyEmpty}>Nothing recorded yet.</Text>
                  )}
                  {(history[d.id] ?? []).map((h: any, i: number) => (
                    <Text key={h.id ?? i} style={s.historyLine}>
                      {actionLabels[h.action] ?? h.action}
                      {h.user?.name ? ` · ${h.user.name}` : ''}
                      {' · '}
                      {shortDate(h.createdAt)}
                    </Text>
                  ))}
                </View>
              )}

              {!!iFiled && d.status === WITHDRAWABLE && (
                <PressableScale
                  onPress={() => withdraw(d)}
                  disabled={busyId === d.id}
                  style={s.withdrawBtn}>
                  <Text style={s.withdrawText}>
                    {busyId === d.id ? 'Withdrawing…' : 'Withdraw — releases the escrow'}
                  </Text>
                </PressableScale>
              )}
            </Sheet>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  card: { padding: spacing.lg, gap: spacing.sm, marginBottom: spacing.md },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  campaign: { fontSize: 15, fontWeight: '700', color: onPaper.primary },
  parties: { fontSize: 12, color: onPaper.secondary, marginTop: 3, lineHeight: 17 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  badgeText: { fontSize: 9, letterSpacing: 1 },
  reason: { fontSize: 13.5, color: onPaper.primary, lineHeight: 20 },
  // No inset box. A settlement is part of this record, not a note pinned to
  // it, so a rule opens it the way a document opens a section.
  outcome: { gap: spacing.xs },
  outcomeRule: { marginBottom: spacing.md },
  outcomeLabel: { fontSize: 8.5, fontWeight: '800', color: onPaper.faint, letterSpacing: 1.2 },
  outcomeLine: { fontSize: 13, fontWeight: '700', color: onPaper.primary, lineHeight: 19 },
  outcomeWhy: { fontSize: 12, color: onPaper.secondary, lineHeight: 17 },
  historyToggle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  historyToggleText: { fontSize: 12, fontWeight: '600', color: onPaper.secondary },
  historyBox: { gap: spacing.xs, paddingLeft: spacing.md, borderLeftWidth: 2, borderLeftColor: onPaper.rule },
  historyLine: { fontSize: 12, color: onPaper.secondary, lineHeight: 17 },
  historyEmpty: { fontSize: 12, color: onPaper.faint },
  withdrawBtn: {
    paddingVertical: 10, borderRadius: radius.md, alignItems: 'center',
    backgroundColor: alpha(identity.ink, 0.055),
  },
  withdrawText: { fontSize: 13, fontWeight: '700', color: identity.seal },
  empty: { alignItems: 'center', paddingVertical: 60, gap: spacing.sm },
  emptyText: { fontSize: 15, fontWeight: '600', color: palette.textDim },
  emptySub: { fontSize: 12, color: palette.textGhost, textAlign: 'center', paddingHorizontal: spacing.xl, lineHeight: 17 },
});
