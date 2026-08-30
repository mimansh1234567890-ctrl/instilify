import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { fromMinor, money } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * Where a creator finds out somebody wants to work with them.
 *
 * A creator had no list of their own applications at all — the brand could see
 * who had applied and the creator could not see where they had. That mattered
 * more once brands could approach creators: an invitation is worthless if it
 * arrives somewhere nobody looks.
 *
 * Invitations and applications are the same object and are shown together on
 * purpose. What differs is who started it, which is worth saying plainly
 * because it changes how a creator reads the offer sitting on it.
 */
const STATUS: Record<string, { label: string; colour: string }> = {
  PENDING: { label: 'Waiting to be seen', colour: palette.textDim },
  VIEWED: { label: 'Seen by the brand', colour: palette.blue },
  SHORTLISTED: { label: 'Shortlisted', colour: palette.cyan },
  // Only true while an offer is actually live — see `labelFor` below.
  NEGOTIATING: { label: 'Offer on the table', colour: palette.amber },
  ACCEPTED: { label: 'Accepted', colour: palette.mint },
  REJECTED: { label: 'Not taken forward', colour: palette.danger },
  WITHDRAWN: { label: 'Withdrawn', colour: palette.textGhost },
  COMPLETED: { label: 'Completed', colour: palette.mint },
};

/**
 * NEGOTIATING does not always mean there is something to respond to.
 *
 * When a brand withdraws an offer, or the creator declines one, the
 * application stays NEGOTIATING with no live offer — and the card went on
 * saying "Offer on the table" with no amount beside it, which is a card that
 * lies to the person reading it.
 */
function labelFor(row: { status: string; offers?: unknown[] }) {
  const base = STATUS[row.status] ?? STATUS.PENDING;
  if (row.status === 'NEGOTIATING' && !(row.offers ?? []).length) {
    return { label: 'Waiting on a new offer', colour: palette.textDim };
  }
  return base;
}

export default function MyApplicationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await api.myApplications()) as any[]);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your applications.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  /**
   * Reloaded whenever the screen comes back into view.
   *
   * Everything loaded on mount only, so with both apps open the other side's
   * action was invisible: a creator accepted and the brand's campaign still
   * said NEGOTIATING with no Fund button until the screen was destroyed and
   * remounted. There was not a single `useFocusEffect` in the app.
   */
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) {
    return <View style={[s.container, s.centre]}><Loading color={palette.primary} /></View>;
  }

  return (
    <View style={s.container}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Your applications</ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={palette.textDim} />}>
        {error ? (
          <Text style={s.error}>{error}</Text>
        ) : rows.length === 0 ? (
          <View style={s.emptyCard}>
            <Ionicons name="paper-plane-outline" size={28} color={palette.textDim} />
            <Text style={s.emptyTitle}>Nothing yet</Text>
            <Text style={s.emptyBody}>
              Campaigns you apply to, and brands who approach you, both appear here.
            </Text>
            <PressableScale style={s.emptyBtn} onPress={() => router.push('/campaign-marketplace')}>
              <Text style={s.emptyBtnText}>Find campaigns</Text>
            </PressableScale>
          </View>
        ) : (
          rows.map((r) => {
            const status = labelFor(r);
            const offer = r.offers?.[0];
            const invited = !!r.invitedBy;
            return (
              <PressableScale
                key={r.id}
                style={s.card}
                onPress={() =>
                  /**
                   * Where the row goes depends on where the deal is.
                   *
                   * Every row opened the negotiation, including accepted,
                   * rejected and completed ones — so a creator whose price was
                   * settled tapped their own deal and landed on a screen with
                   * nothing to do, and a rejected application still opened an
                   * offer composer.
                   */
                  router.push(
                    r.status === 'ACCEPTED' || r.status === 'COMPLETED'
                      ? {
                          pathname: '/campaign-detail',
                          params: { id: String(r.campaign?.id ?? r.campaignId ?? '') },
                        }
                      : {
                          pathname: '/negotiate',
                          params: { applicationId: r.id, title: r.campaign?.title ?? 'Negotiation' },
                        },
                  )
                }>
                {!!invited && (
                  <View style={s.invitedRow}>
                    <Ionicons name="mail-open-outline" size={13} color={palette.primary} />
                    <Text style={s.invitedText}>
                      {r.invitedBy.name} approached you
                    </Text>
                  </View>
                )}
                <Text style={s.title} numberOfLines={1}>{r.campaign?.title ?? 'Campaign'}</Text>
                <Text style={[s.status, { color: status.colour }]}>{status.label}</Text>
                {!!offer && (
                  <Text style={s.offer}>
                    {money(fromMinor(Number(offer.amount)))} on the table
                  </Text>
                )}
                {!!r.agreedAmount && (
                  <Text style={s.agreed}>
                    Agreed at {money(fromMinor(Number(r.agreedAmount)))}
                  </Text>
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
  error: { color: palette.textMuted, fontSize: 15 },
  emptyCard: { alignItems: 'center', padding: 28, borderRadius: 18, backgroundColor: palette.surface, gap: spacing.sm },
  emptyTitle: { color: palette.text, fontSize: 17, fontWeight: '700' },
  emptyBody: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  emptyBtn: { marginTop: spacing.md, paddingVertical: spacing.md, paddingHorizontal: 22, borderRadius: radius.md, backgroundColor: palette.primary },
  emptyBtnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, marginBottom: spacing.md },
  invitedRow: {
    flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start',
    paddingVertical: spacing.xs, paddingHorizontal: 9, borderRadius: radius.pill,
    backgroundColor: alpha(palette.primary, 0.12), marginBottom: spacing.sm,
  },
  invitedText: { color: palette.primary, fontSize: 11, fontWeight: '700' },
  title: { color: palette.text, fontSize: 16, fontWeight: '700' },
  status: { fontSize: 12, fontWeight: '600', marginTop: 3 },
  offer: { color: palette.text, fontSize: 15, fontWeight: '700', marginTop: spacing.sm },
  agreed: { color: palette.mint, fontSize: 13, fontWeight: '600', marginTop: spacing.xs },
});
