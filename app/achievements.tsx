import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

function AchievementsScreenContent() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getCreatorScore();
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load achievements', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const stats = data?.stats || { level: 14, title: 'Rising Star', xp: 7420, xpNext: 10000 };

  const badges = [
    { icon: '🔥', name: 'First Campaign', desc: 'Completed your first campaign', earned: true, date: 'Jan 2026' },
    { icon: '💰', name: '₹1 Lakh Earned', desc: 'Earned ₹1,00,000 in total', earned: true, date: 'Mar 2026' },
    { icon: '⭐', name: '5-Star Rating', desc: 'Maintained 5.0 from 5+ brands', earned: true, date: 'Apr 2026' },
    { icon: '📈', name: '100K Followers', desc: 'Reached 100K followers', earned: true, date: 'Feb 2026' },
    { icon: '🎯', name: '10 Campaigns', desc: 'Completed 10 campaigns', earned: true, date: 'May 2026' },
    { icon: '🤝', name: 'Trusted Creator', desc: '100% completion rate (10+ campaigns)', earned: true, date: 'Jun 2026' },
    { icon: '💎', name: '₹10 Lakh Club', desc: 'Earned ₹10,00,000 in total', earned: true, date: 'Jul 2026' },
    { icon: '🚀', name: '1M Followers', desc: 'Reached 1 million followers', earned: true, date: 'Aug 2026' },
    { icon: '👑', name: 'Top 1% Creator', desc: 'In the top 1% by engagement', earned: false, progress: 87 },
    { icon: '🌍', name: 'Global Reach', desc: 'Audience from 10+ countries', earned: false, progress: 70 },
    { icon: '🎬', name: 'Content Machine', desc: 'Post 365 pieces of content', earned: false, progress: 45 },
    { icon: '💼', name: '₹1 Crore Club', desc: 'Earned ₹1,00,00,000 in total', earned: false, progress: 18 },
  ];

  const streaks = [
    { name: 'Daily Login', current: 23, best: 45, icon: 'flame' },
    { name: 'Weekly Post', current: 8, best: 12, icon: 'calendar' },
    { name: 'Campaign Win', current: 3, best: 5, icon: 'trophy' },
  ];

  const badgesToRender = data?.badges || badges;
  const streaksToRender = data?.streaks || streaks;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Achievements</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Level Card */}
        <View style={s.levelCard}>
          <LinearGradient colors={['rgba(0,212,255,0.08)', 'rgba(168,85,247,0.08)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.levelGrad}>
            <View style={s.levelTop}>
              <View>
                <Text style={s.levelLabel}>Level {stats.level}</Text>
                <Text style={s.levelTitle}>{stats.title}</Text>
              </View>
              <View style={s.xpBadge}><Text style={s.xpText}>{stats.xp.toLocaleString()} XP</Text></View>
            </View>
            <View style={s.xpBar}>
              <View style={[s.xpBarFill, { width: `${(stats.xp / stats.xpNext) * 100}%` }]} />
            </View>
            <Text style={s.xpRemaining}>{(stats.xpNext - stats.xp).toLocaleString()} XP to Level {stats.level + 1}</Text>
          </LinearGradient>
        </View>

        {/* Streaks */}
        <Text style={s.sectionTitle}>Active Streaks</Text>
        <View style={s.streakRow}>
          {streaksToRender.map((streak: any, i: number) => (
            <View key={i} style={s.streakCard}>
              <Ionicons name={streak.icon as any} size={20} color={palette.amber} />
              <Text style={s.streakValue}>{streak.current}</Text>
              <Text style={s.streakName}>{streak.name}</Text>
              <Text style={s.streakBest}>Best: {streak.best}</Text>
            </View>
          ))}
        </View>

        {/* Earned Badges */}
        <Text style={s.sectionTitle}>Earned ({badgesToRender.filter((b: any) => b.earned).length})</Text>
        <View style={s.badgeGrid}>
          {badgesToRender.filter((b: any) => b.earned).map((badge: any, i: number) => (
            <View key={i} style={s.badgeCard}>
              <Text style={s.badgeIcon}>{badge.icon}</Text>
              <Text style={s.badgeName}>{badge.name}</Text>
              <Text style={s.badgeDesc}>{badge.desc}</Text>
              <Text style={s.badgeDate}>{badge.date}</Text>
            </View>
          ))}
        </View>

        {/* Locked Badges */}
        <Text style={s.sectionTitle}>In Progress ({badgesToRender.filter((b: any) => !b.earned).length})</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {badgesToRender.filter((b: any) => !b.earned).map((badge: any, i: number) => (
            <View key={i} style={s.lockedCard}>
              <Text style={s.lockedIcon}>{badge.icon}</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.lockedName}>{badge.name}</Text>
                <Text style={s.lockedDesc}>{badge.desc}</Text>
                <View style={s.progressBar}><View style={[s.progressFill, { width: `${badge.progress ?? 0}%` }]} /></View>
              </View>
              <Text style={s.progressPct}>{badge.progress}%</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  levelCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg, borderWidth: 1, borderColor: alpha(palette.primary, 0.15) },
  levelGrad: { padding: spacing.xl },
  levelTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  levelLabel: { fontSize: 11, color: palette.textDim, fontWeight: '700' },
  levelTitle: { fontSize: 22, fontWeight: '900', color: palette.text, marginTop: 2 },
  xpBadge: { backgroundColor: alpha(palette.amber, 0.12), paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  xpText: { fontSize: 11, fontWeight: '700', color: palette.amber },
  xpBar: { height: 6, backgroundColor: palette.surfaceHigh, borderRadius: 3, marginTop: spacing.lg, overflow: 'hidden' },
  xpBarFill: { height: 6, borderRadius: 3, backgroundColor: palette.primary },
  xpRemaining: { fontSize: 10, color: palette.textDim, marginTop: spacing.sm },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  streakRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg },
  streakCard: { flex: 1, alignItems: 'center', padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, gap: 2 },
  streakValue: { fontSize: 22, fontWeight: '900', color: palette.amber },
  streakName: { fontSize: 9, color: palette.textDim, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  streakBest: { fontSize: 9, color: palette.textGhost },
  badgeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  badgeCard: { width: (width - spacing.lg * 2 - spacing.sm) / 2, alignItems: 'center', padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  badgeIcon: { fontSize: 28 },
  badgeName: { fontSize: 11, fontWeight: '700', color: palette.text, marginTop: spacing.sm, textAlign: 'center' },
  badgeDesc: { fontSize: 9, color: palette.textDim, textAlign: 'center', marginTop: 2 },
  badgeDate: { fontSize: 8, color: palette.textGhost, marginTop: 4 },
  lockedCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border, opacity: 0.7 },
  lockedIcon: { fontSize: 24 },
  lockedName: { fontSize: 13, fontWeight: '600', color: palette.text },
  lockedDesc: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  progressBar: { height: 4, backgroundColor: palette.surfaceHigh, borderRadius: 2, marginTop: spacing.sm, overflow: 'hidden' },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: palette.primary },
  progressPct: { fontSize: 12, fontWeight: '700', color: palette.textDim },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */

export default function AchievementsScreen() {
  return (
    <FeatureGate feature="achievements">
      <AchievementsScreenContent />
    </FeatureGate>
  );
}
