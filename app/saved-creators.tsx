import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { money, fromMinor } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * The retention loop: campaign completed → creator saved → creator remembered
 * → creator rebooked.
 *
 * Completion used to be a terminal state with no next action, which is why
 * nothing brought anyone back. Rebooking here opens the *previous terms* and
 * nothing more — the old price is a starting point for a conversation, not a
 * decision the app makes on the brand's behalf, so it ends in a fresh
 * negotiation like any other deal.
 */
export default function SavedCreatorsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [saved, setSaved] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rebook, setRebook] = useState<any | null>(null);

  const load = useCallback(async () => {
    try {
      setSaved((await api.getSavedCreators()) as any[]);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your saved creators.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openRebook = async (creatorId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      setRebook(await api.getRebookContext(creatorId));
    } catch (err) {
      showToast('error', 'No history yet', err instanceof Error ? err.message : undefined);
    }
  };

  const remove = async (creatorId: string) => {
    try {
      await api.unsaveCreator(creatorId);
      showToast('success', 'Removed');
      load();
    } catch (err) {
      showToast('error', 'Could not remove', err instanceof Error ? err.message : undefined);
    }
  };

  if (loading) {
    return <View style={[s.container, s.centre]}><Loading color={palette.primary} /></View>;
  }

  return (
    <ScrollView
      style={s.container}
      contentContainerStyle={{ padding: spacing.xl, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={palette.textDim} />}>
      <ScreenTitle hidden>Saved creators</ScreenTitle>
      {/* There was no way out of this screen.
          Every route in this app runs under `headerShown: false`, so each one
          draws its own back control — and this one drew none. On web there is
          no swipe-back gesture, so a creator who opened it from the profile
          menu got "Saved creators / This action is for brand accounts" and a
          dead end. Rendered and confirmed before changing it. */}
      <PressableScale
        onPress={() => router.back()}
        style={s.backBtn}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={22} color={palette.text} />
      </PressableScale>
      <Text style={s.title}>Saved creators</Text>

      {error ? (
        <Text style={s.errorText}>{error}</Text>
      ) : saved.length === 0 ? (
        <View style={s.emptyCard}>
          <Ionicons name="bookmark-outline" size={28} color={palette.textDim} />
          <Text style={s.emptyTitle}>Nobody saved yet</Text>
          <Text style={s.emptyBody}>
            After a campaign finishes, save the creators you would work with again. They show up
            here with what you did together.
          </Text>
        </View>
      ) : (
        saved.map((c) => (
          <View key={c.id} style={s.card}>
            <View style={s.cardHead}>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{c.name}</Text>
                <Text style={s.meta}>
                  {c.completedCampaigns} campaign{c.completedCampaigns === 1 ? '' : 's'} together
                </Text>
              </View>
              <PressableScale onPress={() => remove(c.linkedUserId)} hitSlop={8} accessibilityLabel={`Remove ${c.name}`}>
                <Ionicons name="close" size={18} color={palette.textDim} />
              </PressableScale>
            </View>

            {!!c.notes && <Text style={s.note}>{c.notes}</Text>}
            {!!c.tags?.length && (
              <View style={s.tags}>
                {c.tags.map((t: string) => (
                  <View key={t} style={s.tag}><Text style={s.tagText}>{t}</Text></View>
                ))}
              </View>
            )}

            <View style={s.actions}>
              {/* A saved creator with no route to their profile is a bookmark
                  that cannot be acted on. */}
              <PressableScale
                style={s.profileBtn}
                onPress={() =>
                  router.push({ pathname: '/creator-detail', params: { id: c.linkedUserId, name: c.name } })
                }>
                <Ionicons name="person-outline" size={16} color={palette.textDim} />
                <Text style={s.profileText}>Profile</Text>
              </PressableScale>
              <PressableScale style={s.rebookBtn} onPress={() => openRebook(c.linkedUserId)}>
                <Ionicons name="repeat" size={16} color={palette.primary} />
                <Text style={s.rebookText}>Rebook</Text>
              </PressableScale>
            </View>
          </View>
        ))
      )}

      {!!rebook && (
        <View style={s.sheet}>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>Last time</Text>
            <PressableScale onPress={() => setRebook(null)} hitSlop={8} accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={palette.textDim} />
            </PressableScale>
          </View>
          <Text style={s.sheetCampaign}>{rebook.previousCampaign?.title}</Text>
          <Text style={s.sheetPrice}>{money(fromMinor(Number(rebook.previousTerms?.agreedAmount ?? 0)))}</Text>
          {(rebook.previousTerms?.milestones ?? []).map((m: any, i: number) => (
            <Text key={i} style={s.sheetMilestone}>
              • {m.title} — {money(fromMinor(Number(m.amount)))}
            </Text>
          ))}
          {!!rebook.yourReview && (
            <Text style={s.sheetReview}>You rated them {rebook.yourReview.rating}/5</Text>
          )}
          <Text style={s.sheetNote}>{rebook.note}</Text>
          <PressableScale
            style={s.sheetBtn}
            onPress={() => {
              const creator = rebook.creatorId;
              const name = saved.find((c) => c.linkedUserId === creator)?.name ?? 'them';
              setRebook(null);
              // Carried as a starting point, not applied: the brand still sees
              // and confirms every number before anything is agreed or funded.
              router.push({
                pathname: '/campaign-new',
                params: {
                  rebookTitle: rebook.previousCampaign?.title ?? '',
                  rebookBudget: String(fromMinor(Number(rebook.previousTerms?.agreedAmount ?? 0))),
                  rebookCreator: creator,
                  rebookCreatorName: name,
                },
              });
            }}>
            <Text style={s.sheetBtnText}>Book again with these terms</Text>
          </PressableScale>
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  backBtn: { width: 40, height: 40, marginLeft: -8, alignItems: 'flex-start', justifyContent: 'center' },
  title: { color: palette.text, fontSize: 28, fontWeight: '800', marginBottom: 18 },
  errorText: { color: palette.textMuted, fontSize: 15 },
  emptyCard: { alignItems: 'center', padding: 28, borderRadius: 18, backgroundColor: palette.surface, gap: spacing.sm },
  emptyTitle: { color: palette.text, fontSize: 17, fontWeight: '700' },
  emptyBody: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 20 },

  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, marginBottom: spacing.md },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  name: { color: palette.text, fontSize: 16, fontWeight: '700' },
  meta: { color: palette.textDim, fontSize: 12, marginTop: 2 },
  note: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  tag: { paddingVertical: spacing.xs, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: palette.fill },
  tagText: { color: palette.textMuted, fontSize: 11, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: spacing.sm },
  profileBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10,
    backgroundColor: alpha(palette.textDim, 0.1),
  },
  profileText: { color: palette.textDim, fontSize: 13, fontWeight: '600' },
  rebookBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  rebookText: { color: palette.primary, fontSize: 14, fontWeight: '700' },

  sheet: { marginTop: spacing.xl, padding: 18, borderRadius: 18, backgroundColor: palette.surfaceRaised, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.borderStrong },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  sheetCampaign: { color: palette.text, fontSize: 17, fontWeight: '700', marginTop: spacing.sm },
  sheetPrice: { color: palette.text, fontSize: 26, fontWeight: '800', marginTop: 2 },
  sheetMilestone: { color: palette.textMuted, fontSize: 13, marginTop: 6 },
  sheetReview: { color: palette.amber, fontSize: 13, marginTop: 10 },
  sheetNote: { color: palette.textGhost, fontSize: 12, lineHeight: 18, marginTop: spacing.md },
  sheetBtn: { marginTop: 14, paddingVertical: 13, borderRadius: radius.md, backgroundColor: palette.primary, alignItems: 'center' },
  sheetBtnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
});
