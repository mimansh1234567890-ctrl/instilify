import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { monthYear } from '@/lib/dates';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';

const { width } = Dimensions.get('window');

function AchievementsScreenContent() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [progress, setProgress] = useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const [res, prog] = await Promise.all([
            api.myReputation(),
            api.getBadgeProgress(),
          ]);
          setData(res);
          setProgress(prog);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load achievements', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  /**
   * Everything here now comes from something that was measured.
   *
   * `getCreatorScore` has never returned `stats`, `badges` or `streaks`, so
   * the old `data?.x || [...]` fallbacks were the only thing that ever
   * rendered: level 14, 7,420 XP, a 23-day login streak, and eight badges
   * including "₹10 Lakh Club — earned Jul 2026". None of it belonged to
   * whoever was looking. There is no XP or level in the schema at all; the
   * composite score is the real standing, and the badges endpoint has always
   * existed — the screen simply never called it.
   */
  const score: number | null = data?.rated && typeof data.score === 'number' ? data.score : null;
  /*
   * Only the factors that had something to measure. `ReputationService` drops
   * the rest and renormalises the weights over what is left, so a creator
   * whose milestones carried no due dates is not scored on punctuality that
   * was never recorded. Each factor carries its own sentence.
   */
  const factors: { detail: string; counted: boolean }[] =
    (data?.factors ?? []).filter((f: { counted: boolean }) => f.counted);
  const unratedReason: string | null = data && !data.rated ? (data.reason ?? null) : null;
  const measured = progress?.stats ?? null;
  const allBadges: any[] = progress?.badges ?? [];
  const earnedBadges = allBadges.filter((b) => b.earned);
  const openBadges = allBadges.filter((b) => !b.earned);

  /* The catalogue has no icon field; the category is what it does carry. */
  const CATEGORY_ICON: Record<string, any> = {
    campaigns: 'briefcase-outline',
    earnings: 'cash-outline',
    reviews: 'star-outline',
    audience: 'people-outline',
    trust: 'shield-checkmark-outline',
    achievement: 'trophy-outline',
  };
  const iconFor = (b: any) => CATEGORY_ICON[b.category] ?? 'trophy-outline';

  const scoreLabel =
    score === null ? null
    : score >= 85 ? 'Excellent'
    : score >= 70 ? 'Strong'
    : score >= 50 ? 'Building'
    : 'Getting started';

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Achievements</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Creator score — the real composite, not a level. */}
        {score !== null && (
          <View style={s.levelCard}>
            <LinearGradient
              colors={[alpha(palette.brand, 0.10), alpha(palette.brandStrong, 0.08)]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.levelGrad}>
              <View style={s.levelTop}>
                <View>
                  <Text style={s.levelLabel}>CREATOR SCORE</Text>
                  <Text style={s.levelTitle}>{scoreLabel}</Text>
                </View>
                <View style={s.xpBadge}><Text style={s.xpText}>{score} / 100</Text></View>
              </View>
              <View style={s.xpBar}>
                <View style={[s.xpBarFill, { width: `${Math.max(0, Math.min(100, score))}%` }]} />
              </View>
              {factors.length > 0 && (
                <Text style={s.xpRemaining}>{factors.map((f) => f.detail).join(' · ')}</Text>
              )}
            </LinearGradient>
          </View>
        )}

        {/* What the badges are judged on — the same numbers, shown plainly. */}
        {!!measured && (
          <>
            <Text style={s.sectionTitle}>Your Numbers</Text>
            <View style={s.streakRow}>
              <View style={s.streakCard}>
                <Ionicons name="briefcase-outline" size={20} color={palette.brand} />
                <Text style={s.streakValue}>{measured.completedCampaigns}</Text>
                <Text style={s.streakName}>Campaigns</Text>
              </View>
              <View style={s.streakCard}>
                <Ionicons name="cash-outline" size={20} color={palette.brand} />
                <Text style={s.streakValue}>{measured.earnings}</Text>
                <Text style={s.streakName}>Payouts</Text>
              </View>
              <View style={s.streakCard}>
                <Ionicons name="star-outline" size={20} color={palette.brand} />
                <Text style={s.streakValue}>{measured.reviews}</Text>
                <Text style={s.streakName}>Reviews</Text>
              </View>
            </View>
          </>
        )}

        {/* Earned */}
        {earnedBadges.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Earned ({earnedBadges.length})</Text>
            <View style={s.badgeGrid}>
              {earnedBadges.map((badge: any) => (
                <View key={badge.id} style={s.badgeCard}>
                  <Ionicons name={iconFor(badge)} size={26} color={palette.brand} />
                  <Text style={s.badgeName}>{badge.name}</Text>
                  <Text style={s.badgeDesc}>{badge.description}</Text>
                  {!!badge.awardedAt && (
                    <Text style={s.badgeDate}>
                      {monthYear(badge.awardedAt)}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          </>
        )}

        {/* In progress */}
        {openBadges.length > 0 && (
          <>
            <Text style={s.sectionTitle}>In Progress ({openBadges.length})</Text>
            <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
              {openBadges.map((badge: any) => (
                <View key={badge.id} style={s.lockedCard}>
                  <Ionicons name={iconFor(badge)} size={22} color={palette.textGhost} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.lockedName}>{badge.name}</Text>
                    <Text style={s.lockedDesc}>{badge.description}</Text>
                    {badge.progress !== null && (
                      <View style={s.progressBar}>
                        <View style={[s.progressFill, { width: `${badge.progress}%` }]} />
                      </View>
                    )}
                  </View>
                  {badge.progress !== null && <Text style={s.progressPct}>{badge.progress}%</Text>}
                </View>
              ))}
            </View>
          </>
        )}

        {/*
          * A creator with badges but no score would otherwise see the card
          * simply missing. The server says why, in its own words.
          */}
        {!loading && score === null && allBadges.length > 0 && unratedReason !== null && (
          <View style={s.emptyWrap}>
            <Text style={s.emptyText}>{unratedReason}</Text>
          </View>
        )}

        {!loading && allBadges.length === 0 && score === null && (
          <View style={s.emptyWrap}>
            <Ionicons name="trophy-outline" size={38} color={palette.textGhost} />
            <Text style={s.emptyTitle}>Nothing to show yet</Text>
            <Text style={s.emptyText}>Complete a campaign and your score and badges start here.</Text>
          </View>
        )}

      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  levelCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg, borderWidth: 1, borderColor: alpha(palette.primary, 0.15) },
  levelGrad: { padding: spacing.xl },
  levelTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  levelLabel: { fontSize: 11, color: palette.textDim, fontWeight: '700' },
  levelTitle: { fontSize: 22, fontWeight: '900', color: palette.text, marginTop: 2 },
  xpBadge: { backgroundColor: alpha(palette.amber, 0.12), paddingHorizontal: 10, paddingVertical: spacing.xs, borderRadius: radius.pill },
  xpText: { fontSize: 11, fontWeight: '700', color: palette.amber },
  xpBar: { height: 6, backgroundColor: palette.surfaceHigh, borderRadius: 3, marginTop: spacing.lg, overflow: 'hidden' },
  xpBarFill: { height: 6, borderRadius: 3, backgroundColor: palette.primary },
  xpRemaining: { fontSize: 10, color: palette.textDim, marginTop: spacing.sm },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  streakRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg },
  streakCard: { flex: 1, alignItems: 'center', padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, gap: 2 },
  streakValue: { fontSize: 22, fontWeight: '900', color: palette.text },
  streakName: { fontSize: 9, color: palette.textDim, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  emptyWrap: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  emptyText: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  badgeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  badgeCard: { width: (width - spacing.lg * 2 - spacing.sm) / 2, alignItems: 'center', padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  badgeName: { fontSize: 11, fontWeight: '700', color: palette.text, marginTop: spacing.sm, textAlign: 'center' },
  badgeDesc: { fontSize: 9, color: palette.textDim, textAlign: 'center', marginTop: 2 },
  badgeDate: { fontSize: 8, color: palette.textGhost, marginTop: spacing.xs },
  lockedCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border, opacity: 0.7 },
  lockedName: { fontSize: 13, fontWeight: '600', color: palette.text },
  lockedDesc: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  progressBar: { height: 4, backgroundColor: palette.surfaceHigh, borderRadius: 2, marginTop: spacing.sm, overflow: 'hidden' },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: palette.primary },
  progressPct: { fontSize: 12, fontWeight: '700', color: palette.textDim },
});

export default function AchievementsScreen() {
  return (
          <AchievementsScreenContent />
  );
}
