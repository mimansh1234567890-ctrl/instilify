import React, { useState, useEffect } from 'react';
import {
  View, Text, ScrollView, StyleSheet, ActivityIndicator, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, gradients, radius, spacing } from '@/constants/theme';
import { api, type Reliability } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { shortDate } from '@/lib/dates';
import { fromMinor, moneyShort  } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

const { width } = Dimensions.get('window');

type CreatorDash = {
  earned: number;
  totalDeals: number;
  completedDeals: number;
  /** Null until there is at least one deal: a rate over nothing is undefined. */
  completionRate: number | null;
  pendingMilestones: number;
  averageRating: number | null;
  totalFollowers: number;
  recentEarnings: Array<{ amount: number; createdAt: string; description: string }>;
  platformBreakdown: Array<{
    platform: string;
    username: string;
    followers: number;
    mediaCount: number;
  }>;
};

const PLATFORM_ICONS: Record<string, string> = {
  YOUTUBE: 'logo-youtube',
  INSTAGRAM: 'logo-instagram',
  TIKTOK: 'logo-tiktok',
  TWITTER: 'logo-twitter',
  LINKEDIN: 'logo-linkedin',
  FACEBOOK: 'logo-facebook',
};

const PLATFORM_COLORS: Record<string, string> = {
  YOUTUBE: '#FF0000',
  INSTAGRAM: '#E4405F',
  TIKTOK: '#69C9D0',
  TWITTER: '#1DA1F2',
  LINKEDIN: '#0A66C2',
  FACEBOOK: '#1877F2',
};

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

export default function CreatorPerformanceScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [dash, setDash] = useState<CreatorDash | null>(null);
  /**
   * The habits a brand sees on your profile, shown back to you.
   *
   * On-time appears here and deliberately not on the brand-facing profile:
   * "Track record" there already answers on-time from a different definition
   * (approved by the due date, not submitted by it), and one of the two has to
   * own that number. This one is the half you control, which is what makes it
   * worth telling you about — the other half is how fast the brand reviewed.
   */
  const [reliability, setReliability] = useState<Reliability | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.getCreatorDashboard();
        setDash(data as CreatorDash);
      } catch {
        // fail silently — show empty state
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    // Separate from the dashboard load so a failure here leaves the earnings
    // on screen rather than blanking the page over a secondary panel.
    api.getReliability(user.id).then(setReliability).catch(() => {});
  }, [user?.id]);

  if (loading) {
    return (
      <SafeAreaView style={s.safe}>
        <Loading color={palette.primary} style={{ marginTop: 100 }} />
      </SafeAreaView>
    );
  }

  const d = dash;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Creator Performance</ScreenTitle>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>

        {/* Earnings Hero */}
        <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.earningsCard}>
          <Text style={s.earningsLabel}>Lifetime Earnings</Text>
          {/* `earned` is `totalEarned._sum.amount`, and Transaction.amount is BigInt
                paise — so this hero printed lifetime earnings a hundred times
                too large. It is the largest number on the screen and the one a
                creator is most likely to believe. */}
          <Text style={s.earningsValue}>{d ? moneyShort(fromMinor(Number(d.earned))) : '₹0'}</Text>
          <View style={s.earningsSubRow}>
            <View style={s.earningsStat}>
              <Text style={s.earningsStatValue}>{d?.totalDeals ?? 0}</Text>
              <Text style={s.earningsStatLabel}>Total Deals</Text>
            </View>
            <View style={s.earningsStatDivider} />
            <View style={s.earningsStat}>
              {/* An em dash with no deals, the way Avg Rating beside it
                  already does. "0%" here reads as failing everything, and it
                  is the figure a brand weighs before hiring — a creator who
                  has finished no deals has not failed any. */}
              <Text style={s.earningsStatValue}>
                {d?.completionRate != null ? `${d.completionRate}%` : '—'}
              </Text>
              <Text style={s.earningsStatLabel}>Completion</Text>
            </View>
            <View style={s.earningsStatDivider} />
            <View style={s.earningsStat}>
              <Text style={s.earningsStatValue}>{d?.averageRating?.toFixed(1) ?? '—'}</Text>
              <Text style={s.earningsStatLabel}>Avg Rating</Text>
            </View>
          </View>
        </LinearGradient>

        {/* Quick Stats */}
        <View style={s.statsGrid}>
          {[
            { icon: 'checkmark-done', label: 'Completed', value: String(d?.completedDeals ?? 0), color: palette.mint },
            { icon: 'time', label: 'Pending Reviews', value: String(d?.pendingMilestones ?? 0), color: palette.amber },
            { icon: 'people', label: 'Total Followers', value: d ? formatNumber(d.totalFollowers) : '0', color: palette.primary },
            { icon: 'star', label: 'Rating', value: d?.averageRating?.toFixed(1) ?? '—', color: '#FFD700' },
          ].map((stat) => (
            <View key={stat.label} style={s.statCard}>
              <View style={[s.statIconBg, { backgroundColor: alpha(stat.color, 0.1) }]}>
                <Ionicons name={stat.icon as any} size={20} color={stat.color} />
              </View>
              <Text style={s.statValue}>{stat.value}</Text>
              <Text style={s.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>

        {/* How you work, from settled records */}
        {!!reliability && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>How you work</Text>
            {[
              {
                label: 'Typical reply to an offer',
                figure: reliability.replyHours,
                render: (v: number) => (v < 1 ? `${Math.round(v * 60)}m` : `${v}h`),
              },
              {
                label: 'Submitted by the deadline',
                figure: reliability.onTimeRate,
                render: (v: number) => `${Math.round(v * 100)}%`,
              },
              {
                label: 'Revision rounds per milestone',
                figure: reliability.revisions,
                render: (v: number) => String(v),
              },
            ].map(({ label, figure, render }) => (
              <View key={label} style={s.platformRow}>
                <View style={s.platformInfo}>
                  <Text style={s.platformName}>{label}</Text>
                  {/* The reason travels with the blank, so an empty figure
                      reads as "not known yet" rather than as a bad score. */}
                  {figure.reason ? <Text style={s.platformHandle}>{figure.reason}</Text> : null}
                </View>
                <View style={s.platformStats}>
                  <Text style={s.platformFollowers}>
                    {figure.value !== null ? render(figure.value) : '—'}
                  </Text>
                  {figure.value !== null ? (
                    <Text style={s.platformFollowersLabel}>
                      {figure.samples} {figure.samples === 1 ? 'record' : 'records'}
                    </Text>
                  ) : null}
                </View>
              </View>
            ))}
            {reliability.caveats.map((c) => (
              <Text key={c} style={s.platformHandle}>{c}</Text>
            ))}
          </View>
        )}

        {/* Platform Breakdown */}
        {!!d && d.platformBreakdown.length > 0 && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>Connected Platforms</Text>
            {d.platformBreakdown.map((p) => (
              <View key={p.platform} style={s.platformRow}>
                <View style={[s.platformIconBg, { backgroundColor: alpha(PLATFORM_COLORS[p.platform] || palette.textDim, 0.12) }]}>
                  <Ionicons name={(PLATFORM_ICONS[p.platform] || 'globe') as any} size={20} color={PLATFORM_COLORS[p.platform] || palette.textDim} />
                </View>
                <View style={s.platformInfo}>
                  <Text style={s.platformName}>{p.platform}</Text>
                  <Text style={s.platformHandle}>@{p.username}</Text>
                </View>
                <View style={s.platformStats}>
                  <Text style={s.platformFollowers}>{formatNumber(p.followers)}</Text>
                  <Text style={s.platformFollowersLabel}>followers</Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Recent Earnings */}
        {!!d && d.recentEarnings.length > 0 && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>Recent Earnings</Text>
            {d.recentEarnings.map((tx, i) => (
              <View key={i} style={s.txRow}>
                <View style={s.txIconBg}>
                  <Ionicons name="arrow-down" size={16} color={palette.mint} />
                </View>
                <View style={s.txInfo}>
                  <Text style={s.txDesc}>{tx.description || 'Campaign payment'}</Text>
                  <Text style={s.txDate}>{shortDate(tx.createdAt)}</Text>
                </View>
                <Text style={s.txAmount}>+{moneyShort(fromMinor(Number(tx.amount)))}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Empty state */}
        {!d && (
          <View style={s.empty}>
            <Ionicons name="bar-chart" size={48} color={palette.textMuted} />
            <Text style={s.emptyTitle}>No Data Yet</Text>
            <Text style={s.emptyText}>Complete your first campaign deal to see your performance metrics here.</Text>
          </View>
        )}

      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: palette.border },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  content: { padding: spacing.lg, paddingBottom: 100 },

  earningsCard: { borderRadius: radius.xl, padding: spacing.xl, marginBottom: spacing.lg },
  earningsLabel: { fontSize: 14, color: 'rgba(255,255,255,0.7)', marginBottom: spacing.xs },
  earningsValue: { fontSize: 36, fontWeight: '800', color: palette.onPrimary, letterSpacing: -1 },
  earningsSubRow: { flexDirection: 'row', marginTop: spacing.lg, gap: spacing.md },
  earningsStat: { flex: 1, alignItems: 'center' },
  earningsStatValue: { fontSize: 18, fontWeight: '700', color: palette.onPrimary },
  earningsStatLabel: { fontSize: 11, color: 'rgba(255,255,255,0.6)', marginTop: 2 },
  earningsStatDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.2)' },

  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.lg },
  statCard: { width: (width - spacing.lg * 2 - spacing.sm) / 2, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  statIconBg: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  statValue: { fontSize: 22, fontWeight: '700', color: palette.text },
  statLabel: { fontSize: 12, color: palette.textDim, marginTop: 2 },

  section: { marginBottom: spacing.xl },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: palette.text, marginBottom: spacing.md },

  platformRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, borderWidth: 1, borderColor: palette.border },
  platformIconBg: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  platformInfo: { flex: 1 },
  platformName: { fontSize: 14, fontWeight: '600', color: palette.text },
  platformHandle: { fontSize: 12, color: palette.textDim },
  platformStats: { alignItems: 'flex-end' },
  platformFollowers: { fontSize: 16, fontWeight: '700', color: palette.text },
  platformFollowersLabel: { fontSize: 10, color: palette.textDim },

  txRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: palette.border },
  txIconBg: { width: 32, height: 32, borderRadius: radius.sm, backgroundColor: alpha(palette.mint, 0.1), alignItems: 'center', justifyContent: 'center' },
  txInfo: { flex: 1 },
  txDesc: { fontSize: 14, fontWeight: '500', color: palette.text },
  txDate: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  txAmount: { fontSize: 16, fontWeight: '700', color: palette.mint },

  empty: { alignItems: 'center', paddingVertical: spacing.xxl },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: palette.text, marginTop: spacing.md },
  emptyText: { fontSize: 14, color: palette.textDim, textAlign: 'center', marginTop: spacing.sm, paddingHorizontal: spacing.xl, lineHeight: 20 },
});
