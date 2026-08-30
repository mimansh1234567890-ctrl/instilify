import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { alpha, palette , spacing} from '@/constants/theme';
import { api, Reputation } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * "What affects my score?", answered directly.
 *
 * The score is deliberately not built on follower count — followers are the
 * number every other platform already reports, and they say nothing about
 * whether a brand gets what it paid for. Only settled outcomes move it.
 *
 * The whole calculation is shown rather than just the number, because a
 * reputation a creator cannot interrogate is one they cannot improve. Factors
 * with no data are marked as not counted rather than silently scored zero.
 */
const FACTOR_TITLES: Record<string, string> = {
  completion: 'Deals completed',
  onTime: 'Delivered on time',
  disputeFree: 'Free of disputes',
  repeatBrands: 'Brands who came back',
  reviews: 'Reviews',
};

export default function CreatorScoreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { userId } = useLocalSearchParams<{ userId?: string }>();

  const [rep, setRep] = useState<Reputation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRep(userId ? await api.getReputation(userId) : await api.myReputation());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the score.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return <View style={[s.container, s.centre]}><Loading color={palette.primary} /></View>;
  }

  return (
    <ScrollView style={s.container} contentContainerStyle={{ padding: spacing.xl, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 }}>
      <ScreenTitle hidden>Creator score</ScreenTitle>
      <PressableScale onPress={() => router.back()} hitSlop={8} style={s.back} accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={24} color={palette.text} />
      </PressableScale>

      {error ? (
        <Text style={s.errorText}>{error}</Text>
      ) : !rep?.rated ? (
        <View style={s.unratedCard}>
          <Ionicons name="ellipse-outline" size={32} color={palette.textDim} />
          <Text style={s.unratedTitle}>Not rated yet</Text>
          <Text style={s.unratedBody}>
            {rep?.reason ?? 'The score appears after the first completed campaign.'}
          </Text>
          <Text style={s.unratedNote}>
            No number is shown rather than an average one — a score you have not earned would not
            mean anything to a brand.
          </Text>
        </View>
      ) : (
        <>
          <View style={s.scoreCard}>
            <Text style={s.scoreValue}>{rep.score}</Text>
            <Text style={s.scoreLabel}>Instilify Creator Score</Text>
          </View>

          <Text style={s.sectionTitle}>What it is made of</Text>
          {rep.factors.map((f) => (
            <View key={f.name} style={s.factor}>
              <View style={s.factorHead}>
                <Text style={s.factorTitle}>{FACTOR_TITLES[f.name] ?? f.name}</Text>
                <Text style={[s.factorValue, !f.counted && s.factorMuted]}>
                  {f.counted ? `${f.value}%` : 'not counted'}
                </Text>
              </View>
              <View style={s.track}>
                <View style={[s.fill, { width: `${f.counted ? (f.value ?? 0) : 0}%` }]} />
              </View>
              <Text style={s.factorDetail}>{f.detail}</Text>
              <Text style={s.factorWeight}>Worth {Math.round(f.weight * 100)}% of the score</Text>
            </View>
          ))}

          <Text style={s.sectionTitle}>Your record</Text>
          <View style={s.historyGrid}>
            <Fact label="Campaigns completed" value={rep.history.campaignsCompleted} />
            <Fact label="Brands worked with" value={rep.history.distinctBrands} />
            <Fact label="Brands who rebooked" value={rep.history.repeatBrands} />
            <Fact label="Milestones delivered" value={rep.history.milestonesDelivered} />
            <Fact label="Delivered on time" value={rep.history.milestonesOnTime} />
            <Fact label="Disputes" value={rep.history.disputes} />
            <Fact label="Reviews" value={rep.history.reviewCount} />
            <Fact label="Average rating" value={rep.history.averageRating ?? '—'} />
          </View>

          <Text style={s.footnote}>
            A factor with nothing to measure is left out and the remaining weights are rebalanced,
            so you are never marked down for a record that does not exist yet.
          </Text>
        </>
      )}
    </ScrollView>
  );
}

function Fact({ label, value }: { label: string; value: number | string }) {
  return (
    <View style={s.fact}>
      <Text style={s.factValue}>{value}</Text>
      <Text style={s.factLabel}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  back: { width: 40, height: 40, justifyContent: 'center' },
  errorText: { color: palette.textMuted, fontSize: 15, marginTop: spacing.xl },

  unratedCard: { alignItems: 'center', padding: 28, borderRadius: 18, backgroundColor: palette.surface, marginTop: spacing.xl, gap: spacing.sm },
  unratedTitle: { color: palette.text, fontSize: 20, fontWeight: '700' },
  unratedBody: { color: palette.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 21 },
  unratedNote: { color: palette.textGhost, fontSize: 12, textAlign: 'center', lineHeight: 18, marginTop: 6 },

  scoreCard: { alignItems: 'center', paddingVertical: 30, borderRadius: 18, backgroundColor: alpha(palette.primary, 0.1), marginTop: spacing.md },
  scoreValue: { color: palette.text, fontSize: 64, fontWeight: '800' },
  scoreLabel: { color: palette.textDim, fontSize: 13, fontWeight: '600', marginTop: 2 },

  sectionTitle: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginTop: 28, marginBottom: spacing.md },
  factor: { marginBottom: spacing.xl },
  factorHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  factorTitle: { color: palette.text, fontSize: 15, fontWeight: '600' },
  factorValue: { color: palette.text, fontSize: 15, fontWeight: '700' },
  factorMuted: { color: palette.textGhost, fontSize: 12, fontWeight: '500' },
  track: { height: 6, borderRadius: 3, backgroundColor: palette.fill, marginTop: spacing.sm, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: palette.primary },
  factorDetail: { color: palette.textMuted, fontSize: 13, marginTop: 6 },
  factorWeight: { color: palette.textGhost, fontSize: 11, marginTop: 2 },

  historyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  fact: { width: '47%', padding: 14, borderRadius: 14, backgroundColor: palette.surface },
  factValue: { color: palette.text, fontSize: 22, fontWeight: '800' },
  factLabel: { color: palette.textDim, fontSize: 12, marginTop: 2 },

  footnote: { color: palette.textGhost, fontSize: 12, lineHeight: 18, marginTop: 28, textAlign: 'center' },
});
