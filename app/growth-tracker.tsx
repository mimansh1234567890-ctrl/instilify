import React from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';

/**
 * Growth, from the snapshots the platform actually took.
 *
 * `/analytics/growth` returns { windowDays, platforms, state } — per platform
 * a state of 'ok' or 'insufficient_history', follower counts, what was gained
 * over the window, and the raw series. The screen read `data?.milestones`,
 * `data?.netNewFollowers` and `data?.nextMilestone`, none of which that
 * endpoint has ever sent, so every creator saw the same thing: +420K net new
 * followers, 1.24M of 1.25M toward a target, "~10,000 away. Estimated to hit
 * by next week!", and a milestone path claiming 1M was reached in Aug 2026.
 * The chart under it was a rotated rectangle with a gradient, labelled
 * "Simulated Chart" in the source.
 *
 * The endpoint's care about not-knowing is the useful part and it was thrown
 * away: two snapshots are the minimum for a difference, and one snapshot is
 * "not enough history to say", not zero growth. That distinction is now what
 * the screen renders.
 */

type Point = { at: string; followers: number };
type Platform = {
  platform: string;
  username?: string | null;
  state: 'ok' | 'insufficient_history';
  snapshots: number;
  followersNow?: number;
  followersGained?: number;
  percentChange?: number | null;
  from?: string;
  to?: string;
  series?: Point[];
};

const PLATFORM_ICON: Record<string, any> = {
  INSTAGRAM: 'logo-instagram',
  YOUTUBE: 'logo-youtube',
  TIKTOK: 'logo-tiktok',
  TWITTER: 'logo-twitter',
  LINKEDIN: 'logo-linkedin',
  FACEBOOK: 'logo-facebook',
};

const compact = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 10_000_000) return `${(n / 10_000_000).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (abs >= 100_000) return `${(n / 100_000).toFixed(1).replace(/\.0$/, '')}L`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
};

const day = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';

/**
 * A sparkline drawn from the real series.
 *
 * Heights are relative to the range within the window, not to zero: a creator
 * going 402,000 to 404,000 has a visible slope here, where a zero-based chart
 * would be a flat line. The floor keeps a bar visible at the minimum.
 */
function Sparkline({ points }: { points: Point[] }) {
  if (points.length < 2) return null;
  const values = points.map((p) => p.followers);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;

  return (
    <View style={s.spark}>
      {points.map((p, i) => {
        const ratio = span === 0 ? 1 : (p.followers - min) / span;
        const last = i === points.length - 1;
        return (
          <View
            key={p.at}
            style={[
              s.sparkBar,
              { height: `${12 + ratio * 88}%`, backgroundColor: last ? palette.brand : alpha(palette.brand, 0.32) },
            ]}
          />
        );
      })}
    </View>
  );
}

function GrowthTrackerScreenContent() {
  const router = useRouter();
  const [loading, setLoading] = React.useState(true);
  const [data, setData] = React.useState<any>(null);
  const [failed, setFailed] = React.useState(false);

  useFocusEffect(
    React.useCallback(() => {
      let live = true;
      const load = async () => {
        try {
          setLoading(true);
          setFailed(false);
          const res = await api.getGrowthTrackerData();
          if (live) setData(res);
        } catch (e: any) {
          if (live) setFailed(true);
          Toast.show({ type: 'error', text1: 'Failed to load growth data', text2: e.message });
        } finally {
          if (live) setLoading(false);
        }
      };
      load();
      return () => { live = false; };
    }, [])
  );

  const platforms: Platform[] = data?.platforms ?? [];
  const windowDays: number = data?.windowDays ?? 30;
  const noAccounts = data?.state === 'no_connected_accounts';

  /* Only platforms with a real difference contribute to a headline total. */
  const measurable = platforms.filter((p) => p.state === 'ok');
  const totalGained = measurable.reduce((sum, p) => sum + (p.followersGained ?? 0), 0);
  const totalNow = measurable.reduce((sum, p) => sum + (p.followersNow ?? 0), 0);

  const header = (
    <View style={s.header}>
      <PressableScale onPress={() => router.back()} style={s.backBtn}>
        <Ionicons name="arrow-back" size={22} color={palette.text} />
      </PressableScale>
      <Text style={s.headerTitle}>Growth</Text>
      <View style={{ width: 36 }} />
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={s.container} edges={['top']}>
        {header}
        <View style={s.stateBody}><ActivityIndicator color={palette.brand} /></View>
      </SafeAreaView>
    );
  }

  if (failed) {
    return (
      <SafeAreaView style={s.container} edges={['top']}>
        {header}
        <View style={s.stateBody}>
          <Ionicons name="cloud-offline-outline" size={38} color={palette.textGhost} />
          <Text style={s.stateTitle}>Couldn't load your growth</Text>
          <Text style={s.stateText}>Check your connection and open this screen again.</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (noAccounts || platforms.length === 0) {
    return (
      <SafeAreaView style={s.container} edges={['top']}>
        {header}
        <View style={s.stateBody}>
          <Ionicons name="link-outline" size={38} color={palette.textGhost} />
          <Text style={s.stateTitle}>No connected accounts</Text>
          <Text style={s.stateText}>
            Connect a social account and we'll start recording your follower counts.
            Growth needs at least two readings to show anything.
          </Text>
          <PressableScale onPress={() => router.push('/connect-socials')} style={s.cta}>
            <Text style={s.ctaText}>Connect an account</Text>
          </PressableScale>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {header}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {measurable.length > 0 && (
          <View style={s.totalCard}>
            <Text style={s.totalLabel}>LAST {windowDays} DAYS</Text>
            <Text style={s.totalValue}>
              {totalGained >= 0 ? '+' : ''}{compact(totalGained)}
            </Text>
            <Text style={s.totalSub}>
              followers across {measurable.length} {measurable.length === 1 ? 'account' : 'accounts'}
              {totalNow > 0 ? ` · ${compact(totalNow)} total` : ''}
            </Text>
          </View>
        )}

        {platforms.map((p) => (
          <View key={p.platform + (p.username ?? '')} style={s.card}>
            <View style={s.cardHead}>
              <Ionicons
                name={PLATFORM_ICON[p.platform] ?? 'globe-outline'}
                size={20}
                color={palette.textMuted}
              />
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>
                  {p.platform.charAt(0) + p.platform.slice(1).toLowerCase()}
                </Text>
                {!!p.username && <Text style={s.cardHandle}>@{p.username}</Text>}
              </View>
              {p.state === 'ok' && p.followersNow !== undefined && (
                <Text style={s.cardNow}>{compact(p.followersNow)}</Text>
              )}
            </View>

            {p.state === 'insufficient_history' ? (
              /* One reading is not zero growth — it is no second point to
                 subtract from, and the screen says which. */
              <View style={s.thinNote}>
                <Ionicons name="hourglass-outline" size={15} color={palette.textDim} />
                <Text style={s.thinNoteText}>
                  {p.snapshots === 0
                    ? 'No readings yet. Check back after the next sync.'
                    : 'One reading so far. Growth needs two to compare.'}
                </Text>
              </View>
            ) : (
              <>
                <Sparkline points={p.series ?? []} />

                <View style={s.metrics}>
                  <View style={s.metric}>
                    <Text style={s.metricValue}>
                      {(p.followersGained ?? 0) >= 0 ? '+' : ''}{compact(p.followersGained ?? 0)}
                    </Text>
                    <Text style={s.metricLabel}>Followers</Text>
                  </View>
                  <View style={s.metric}>
                    <Text style={s.metricValue}>
                      {p.percentChange === null || p.percentChange === undefined
                        ? '—'
                        : `${p.percentChange >= 0 ? '+' : ''}${p.percentChange.toFixed(1)}%`}
                    </Text>
                    <Text style={s.metricLabel}>Change</Text>
                  </View>
                  <View style={s.metric}>
                    <Text style={s.metricValue}>{p.snapshots}</Text>
                    <Text style={s.metricLabel}>Readings</Text>
                  </View>
                </View>

                {!!p.from && !!p.to && (
                  <Text style={s.range}>{day(p.from)} – {day(p.to)}</Text>
                )}
              </>
            )}
          </View>
        ))}

        <View style={s.noteCard}>
          <Ionicons name="information-circle-outline" size={18} color={palette.textDim} />
          <Text style={s.noteText}>
            These are the follower counts recorded from your connected accounts.
            A percentage needs a starting count above zero, so it reads "—" until
            there is one.
          </Text>
        </View>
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
    width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised,
    alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },

  stateBody: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    gap: spacing.sm, paddingHorizontal: spacing.xl,
  },
  stateTitle: { color: palette.text, fontSize: 17, fontWeight: '700' },
  stateText: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  cta: {
    marginTop: spacing.md, backgroundColor: palette.brand,
    paddingHorizontal: spacing.xxl, paddingVertical: spacing.md, borderRadius: radius.pill,
  },
  ctaText: { color: palette.onPrimary, fontWeight: '700', fontSize: 14 },

  totalCard: {
    marginHorizontal: spacing.lg, marginBottom: spacing.md, padding: spacing.xl,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.xl,
    borderWidth: 1, borderColor: palette.border,
  },
  totalLabel: { fontSize: 10, fontWeight: '700', color: palette.textDim, letterSpacing: 0.8 },
  totalValue: { fontSize: 32, fontWeight: '900', color: palette.text, marginTop: 2 },
  totalSub: { fontSize: 12, color: palette.textDim, marginTop: 2 },

  card: {
    marginHorizontal: spacing.lg, marginBottom: spacing.sm, padding: spacing.lg,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { fontSize: 15, fontWeight: '700', color: palette.text },
  cardHandle: { fontSize: 11, color: palette.textDim, marginTop: 1 },
  cardNow: { fontSize: 15, fontWeight: '800', color: palette.text },

  spark: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 3,
    height: 56, marginTop: spacing.lg,
  },
  sparkBar: { flex: 1, borderRadius: 2, minHeight: 3 },

  metrics: { flexDirection: 'row', marginTop: spacing.lg },
  metric: { flex: 1 },
  metricValue: { fontSize: 16, fontWeight: '800', color: palette.text },
  metricLabel: { fontSize: 10, color: palette.textDim, marginTop: 1 },
  range: { fontSize: 10, color: palette.textGhost, marginTop: spacing.sm },

  thinNote: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  thinNoteText: { flex: 1, fontSize: 12, color: palette.textDim, lineHeight: 17 },

  noteCard: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start',
    marginHorizontal: spacing.lg, marginTop: spacing.md, padding: spacing.md,
    backgroundColor: palette.surface, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  noteText: { flex: 1, color: palette.textDim, fontSize: 12, lineHeight: 18 },
});

export default function GrowthTrackerScreen() {
  return <GrowthTrackerScreenContent />;
}
