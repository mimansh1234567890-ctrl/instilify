import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { fromMinor, money } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * What this creator owes, and to whom.
 *
 * There was no such screen. A creator's work lived on `campaign-detail`, one
 * campaign at a time, and only if they found the campaign — the inbox opened
 * the price negotiation, not the job. So "what is due next" could not be
 * answered anywhere in the product, and the honest answer for most creators was
 * that they tracked it in WhatsApp.
 *
 * Two things decide how a row reads, and both used to be on other screens:
 * when it is due, and whether the money behind it is actually held. A milestone
 * on an unfunded deal is a request, not a job, and a creator who cannot tell
 * the difference either starts on trust or waits on a message nobody sent.
 */

const STATUS: Record<string, { label: string; colour: string }> = {
  PENDING: { label: 'Not started', colour: palette.textDim },
  IN_PROGRESS: { label: 'In progress', colour: palette.blue },
  SUBMITTED: { label: 'Waiting on the brand', colour: palette.amber },
  REVISION_REQUESTED: { label: 'Changes asked for', colour: palette.danger },
  APPROVED: { label: 'Approved — payment due', colour: palette.mint },
};

/** Plain words, because "in 0 days" is not a date anyone reads. */
function due(iso?: string | null): { text: string; urgent: boolean } | null {
  if (!iso) return null;
  const days = Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
  if (days < 0) return { text: `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`, urgent: true };
  if (days === 0) return { text: 'Due today', urgent: true };
  if (days === 1) return { text: 'Due tomorrow', urgent: true };
  if (days <= 7) return { text: `Due in ${days} days`, urgent: false };
  return { text: `Due ${shortDate(iso)}`, urgent: false };
}

export default function WorkScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.myWork());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your work.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // On focus, because a brand assigning work while this screen sits open is
  // exactly the case it exists for.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) {
    return (
      <View style={[s.container, s.centre]}>
        <Loading color={palette.primary} />
      </View>
    );
  }

  return (
    <View style={s.container}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Your work</ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={palette.textDim}
          />
        }>
        {!!error && (
          <View style={s.errorRow}>
            <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
            <Text style={s.errorText}>{error}</Text>
          </View>
        )}

        {rows.length === 0 && !error ? (
          <View style={s.empty}>
            <Ionicons name="checkmark-done-outline" size={30} color={palette.textDim} />
            <Text style={s.emptyTitle}>Nothing to make right now</Text>
            <Text style={s.emptyBody}>
              Work appears here once a brand agrees a price with you and assigns a deliverable. You
              will be told when that happens.
            </Text>
            <PressableScale style={s.emptyBtn} onPress={() => router.push('/campaign-marketplace')}>
              <Text style={s.emptyBtnText}>Find campaigns</Text>
            </PressableScale>
          </View>
        ) : (
          rows.map((m) => {
            const status = STATUS[m.status] ?? STATUS.PENDING;
            const when = due(m.dueDate);
            const funded = m.escrow?.funded === true;
            return (
              <PressableScale
                key={m.id}
                style={s.card}
                onPress={() => {
                  Haptics.selectionAsync();
                  router.push({
                    pathname: '/milestone',
                    params: { milestoneId: m.id, campaignId: m.campaignId },
                  });
                }}>
                <View style={s.cardTop}>
                  <Text style={s.campaign} numberOfLines={1}>
                    {m.campaign?.title ?? 'Campaign'}
                  </Text>
                  {!!when && (
                    <Text style={[s.due, when.urgent && { color: palette.danger }]}>{when.text}</Text>
                  )}
                </View>

                <Text style={s.title} numberOfLines={2}>{m.title}</Text>

                <View style={s.metaRow}>
                  <View style={[s.pill, { backgroundColor: alpha(status.colour, 0.14) }]}>
                    <Text style={[s.pillText, { color: status.colour }]}>{status.label}</Text>
                  </View>

                  {/* The question a creator asks before starting, which used to
                      live on a different screen entirely. */}
                  <View
                    style={[
                      s.pill,
                      { backgroundColor: alpha(funded ? palette.mint : palette.amber, 0.14) },
                    ]}>
                    <Ionicons
                      name={funded ? 'lock-closed' : 'hourglass-outline'}
                      size={11}
                      color={funded ? palette.mint : palette.amber}
                    />
                    <Text style={[s.pillText, { color: funded ? palette.mint : palette.amber }]}>
                      {funded ? 'Money held' : m.escrow ? 'Payment not completed' : 'Not funded yet'}
                    </Text>
                  </View>
                </View>

                {!!m.amount && (
                  <Text style={s.amount}>{money(fromMinor(Number(m.amount)))}</Text>
                )}
              </PressableScale>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },

  card: { padding: 14, borderRadius: 14, backgroundColor: palette.surface, marginBottom: 10 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  campaign: { flex: 1, color: palette.textDim, fontSize: 12, fontWeight: '600' },
  due: { color: palette.textDim, fontSize: 12, fontWeight: '700' },
  title: { color: palette.text, fontSize: 15, fontWeight: '700', marginTop: spacing.xs, lineHeight: 21 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xs, paddingHorizontal: 9, borderRadius: radius.pill },
  pillText: { fontSize: 11, fontWeight: '700' },
  amount: { color: palette.text, fontSize: 14, fontWeight: '700', marginTop: spacing.sm },

  empty: { alignItems: 'center', padding: 30, gap: spacing.sm },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  emptyBody: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  emptyBtn: { marginTop: spacing.md, paddingVertical: 11, paddingHorizontal: spacing.xl, borderRadius: radius.md, backgroundColor: palette.primary },
  emptyBtnText: { color: palette.onPrimary, fontSize: 14, fontWeight: '700' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.md },
  errorText: { flex: 1, color: palette.danger, fontSize: 13 },
});
