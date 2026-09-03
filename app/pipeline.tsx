import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { fromMinor, money } from '@/lib/money';
import { useServerData } from '@/lib/useServerData';
import {
  board,
  closedOnes,
  MOVE_LABEL,
  movesFrom,
  whyStuck,
  type Stage,
} from '@/lib/pipeline';

/**
 * Everyone who applied, and where each of them stands.
 *
 * A board, not a drag-and-drop board. This runs on a 390px phone, where
 * dragging a card between columns means holding a finger on something whose
 * destination is off-screen while the board scrolls underneath. Each card
 * carries a control that names where it is going instead — which works with
 * a thumb, works with a keyboard, and can explain why a move is unavailable
 * rather than springing the card back.
 *
 * Columns scroll sideways; the cards in a column stack down. That way a
 * brand with forty applicants can still see the shape of their pipeline.
 */

type Application = {
  id: string;
  status: Stage;
  creatorId: string;
  proposedRate?: number | null;
  agreedAmount?: number | null;
  creator?: { name?: string; handle?: string } | null;
};

export default function PipelineScreen() {
  const { campaignId } = useLocalSearchParams<{ campaignId?: string }>();
  const router = useRouter();
  const [moving, setMoving] = useState<string | null>(null);

  const { data, source, loaded, reload } = useServerData(
    () => api.getCampaign(String(campaignId)) as Promise<{ applications?: Application[] }>,
    null as { applications?: Application[] } | null,
    [campaignId],
  );

  const applications = data?.applications ?? [];

  const move = async (app: Application, to: Stage) => {
    setMoving(app.id);
    try {
      await api.updateApplication(app.id, to);
      showToast('success', MOVE_LABEL[to] ?? 'Moved', app.creator?.name ?? 'Applicant');
      reload();
    } catch (e) {
      showToast('error', 'Not moved', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setMoving(null);
    }
  };

  if (!campaignId) {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Pipeline" />
        <View style={s.body}>
          <View style={s.card}><Text style={s.cardBody}>Open this from a campaign.</Text></View>
        </View>
      </SafeAreaView>
    );
  }

  if (source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Pipeline" />
        <Loading label="Loading everyone who applied" />
      </SafeAreaView>
    );
  }

  const columns = board(applications);
  const closed = closedOnes(applications);

  const card = (app: Application) => {
    const moves = movesFrom(app.status);
    const stuck = whyStuck(app.status);
    const amount = app.agreedAmount ?? app.proposedRate ?? null;

    return (
      <View key={app.id} style={s.applicant}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Open ${app.creator?.name ?? 'this applicant'}`}
          onPress={() =>
            router.push({ pathname: '/creator-detail', params: { id: app.creatorId } })
          }>
          <Text style={s.name} numberOfLines={1}>{app.creator?.name ?? 'Applicant'}</Text>
          {app.creator?.handle ? (
            <Text style={s.handle} numberOfLines={1}>@{app.creator.handle}</Text>
          ) : null}
          {amount != null ? (
            <Text style={s.amount}>
              {money(fromMinor(Number(amount)))}
              {/* Which of the two it is changes what the number means. */}
              <Text style={s.amountKind}>{app.agreedAmount != null ? ' agreed' : ' asking'}</Text>
            </Text>
          ) : null}
        </PressableScale>

        {moves.length > 0 ? (
          <View style={s.moves}>
            {moves.map((to) => (
              <PressableScale
                key={to}
                style={[s.move, to === 'REJECTED' && s.movePass, moving === app.id && s.moveBusy]}
                disabled={moving === app.id}
                accessibilityRole="button"
                accessibilityLabel={`${MOVE_LABEL[to]} ${app.creator?.name ?? 'this applicant'}`}
                onPress={() => move(app, to)}>
                <Text style={[s.moveText, to === 'REJECTED' && s.movePassText]}>
                  {MOVE_LABEL[to]}
                </Text>
              </PressableScale>
            ))}
          </View>
        ) : stuck ? (
          <Text style={s.stuck}>{stuck}</Text>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Pipeline" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {!loaded ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Nothing loaded</Text>
            <Text style={s.cardBody}>
              {source === 'expired'
                ? 'Sign in again to see your pipeline.'
                : 'Could not reach the server. An empty board here would not mean nobody applied.'}
            </Text>
          </View>
        ) : applications.length === 0 ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Nobody has applied yet</Text>
            <Text style={s.cardBody}>
              Applicants appear here as they arrive, and move across as you shortlist and hire.
            </Text>
          </View>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.columns}>
              {columns.map((col) => (
                <View key={col.stage} style={s.column}>
                  <View style={s.columnHead}>
                    <Text style={s.columnLabel}>{col.label}</Text>
                    <View style={s.countPill}>
                      <Text style={s.countText}>{col.items.length}</Text>
                    </View>
                  </View>
                  <Text style={s.columnHint}>{col.hint}</Text>

                  {col.items.length === 0 ? (
                    // An empty column is information: nobody is at that stage.
                    <Text style={s.empty}>Nobody here</Text>
                  ) : (
                    col.items.map(card)
                  )}
                </View>
              ))}
            </ScrollView>

            {closed.length > 0 ? (
              <>
                <Text style={s.section}>Closed</Text>
                {closed.map((app) => (
                  <View key={app.id} style={s.closedRow}>
                    <Ionicons
                      name={app.status === 'REJECTED' ? 'close-circle-outline' : 'exit-outline'}
                      size={16}
                      color={palette.textDim}
                    />
                    <Text style={s.closedName} numberOfLines={1}>
                      {app.creator?.name ?? 'Applicant'}
                    </Text>
                    <Text style={s.closedWhy}>
                      {app.status === 'REJECTED' ? 'You passed' : 'They withdrew'}
                    </Text>
                  </View>
                ))}
              </>
            ) : null}
          </>
        )}

        <Text style={s.footnote}>
          Viewed is written when you actually open an application, so there is no control here that
          marks it — a creator reads it as meaning you looked. Negotiating is reached by making an
          offer, not by moving a card, so a card cannot sit there with no offer behind it.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2 },
  columns: { gap: spacing.md, paddingRight: spacing.lg },
  column: { width: 240, gap: spacing.xs },
  columnHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  columnLabel: { color: palette.text, fontSize: 14, fontWeight: '700', flex: 1 },
  countPill: { minWidth: 24, height: 22, borderRadius: radius.pill, alignItems: 'center',
               justifyContent: 'center', backgroundColor: palette.surfaceHigh, paddingHorizontal: 7 },
  countText: { color: palette.textMuted, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  columnHint: { color: palette.textMuted, fontSize: 11.5, marginBottom: spacing.xs },
  empty: { color: palette.textDim, fontSize: 12.5, paddingVertical: spacing.md },
  applicant: { padding: spacing.md, borderRadius: radius.md, backgroundColor: palette.surface,
               gap: spacing.xs, marginBottom: spacing.xs },
  name: { color: palette.text, fontSize: 14.5, fontWeight: '600' },
  handle: { color: palette.textMuted, fontSize: 12, marginTop: 1 },
  amount: { color: palette.text, fontSize: 13.5, fontWeight: '700', marginTop: 4,
            fontVariant: ['tabular-nums'] },
  amountKind: { color: palette.textMuted, fontSize: 11.5, fontWeight: '500' },
  moves: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs },
  move: { flex: 1, minHeight: 44, borderRadius: radius.sm, alignItems: 'center',
          justifyContent: 'center', backgroundColor: alpha(palette.primary, 0.12) },
  movePass: { backgroundColor: palette.surfaceHigh },
  moveBusy: { opacity: 0.5 },
  moveText: { color: palette.primary, fontSize: 13, fontWeight: '700' },
  movePassText: { color: palette.textDim },
  stuck: { color: palette.textMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.xl, marginBottom: spacing.xs },
  closedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44,
               paddingHorizontal: spacing.md, borderRadius: radius.md,
               backgroundColor: palette.surface, marginBottom: spacing.xs },
  closedName: { color: palette.textMuted, fontSize: 13.5, flex: 1 },
  closedWhy: { color: palette.textDim, fontSize: 12 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.xl },
});
