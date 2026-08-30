import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

type LeaderEntry = {
  userId: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
  value: string;
  rank: number;
  niche?: string;
  change?: string;
};

const MEDAL_COLORS = ['#C0C0C0', '#FFD700', '#CD7F32']; // 2nd, 1st, 3rd

function LeaderboardScreenContent() {
  const router = useRouter();
  const [category, setCategory] = useState<'earnings' | 'engagement' | 'growth' | 'campaigns'>('earnings');
  const [entries, setEntries] = useState<LeaderEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setLoading(true);
      setError(null);
      api.getLeaderboard(category)
        .then((data: LeaderEntry[]) => {
          if (!cancelled) setEntries(data);
        })
        .catch((err: any) => {
          if (!cancelled) setError(err.message ?? 'Failed to load leaderboard');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => { cancelled = true; };
    }, [category]),
  );

  const categories = [
    { key: 'earnings' as const, label: 'Earnings', icon: 'cash' },
    { key: 'engagement' as const, label: 'Engagement', icon: 'heart' },
    { key: 'growth' as const, label: 'Growth', icon: 'trending-up' },
    { key: 'campaigns' as const, label: 'Campaigns', icon: 'megaphone' },
  ];

  const topThree = entries.slice(0, 3);
  // Reorder for podium: [2nd, 1st, 3rd]
  const podium = topThree.length >= 3
    ? [topThree[1], topThree[0], topThree[2]]
    : topThree;
  const rest = entries.slice(3);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Leaderboard</ScreenTitle>
        <View style={s.backBtn} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Categories */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, marginBottom: spacing.xl }}>
          {categories.map(c => (
            <PressableScale key={c.key} onPress={() => setCategory(c.key)} style={[s.catChip, category === c.key && s.catChipActive]}>
              <Ionicons name={c.icon as any} size={14} color={category === c.key ? palette.primary : palette.textDim} />
              <Text style={[s.catText, category === c.key && { color: palette.primary }]}>{c.label}</Text>
            </PressableScale>
          ))}
        </ScrollView>

        {loading ? (
          <Loading size="large" color={palette.primary} style={{ marginTop: 60 }} />
        ) : error ? (
          <View style={{ alignItems: 'center', padding: 40 }}>
            <Ionicons name="alert-circle-outline" size={40} color={palette.danger} />
            <Text style={{ color: palette.textDim, marginTop: spacing.md }}>{error}</Text>
          </View>
        ) : entries.length === 0 ? (
          <View style={{ alignItems: 'center', padding: 40 }}>
            <Ionicons name="trophy-outline" size={40} color={palette.textGhost} />
            <Text style={{ color: palette.textDim, marginTop: spacing.md }}>No rankings yet</Text>
          </View>
        ) : (
          <>
            {/* Podium */}
            {podium.length >= 3 && (
              <View style={s.podiumRow}>
                {podium.map((p, i) => {
                  const heights = [100, 130, 80];
                  const color = MEDAL_COLORS[i];
                  return (
                    <View key={p.userId} style={[s.podiumCol, { marginTop: i === 1 ? 0 : 30 }]}>
                      <View style={[s.podiumAvatar, { borderColor: color }]}>
                        <Text style={s.podiumAvatarText}>{(p.name ?? '?').charAt(0)}</Text>
                        {p.rank === 1 && <Ionicons name="trophy" size={16} color={palette.amber} style={s.crown} />}
                      </View>
                      <Text style={s.podiumName} numberOfLines={1}>{p.name}</Text>
                      <Text style={s.podiumHandle}>@{p.handle}</Text>
                      <Text style={[s.podiumValue, { color }]}>{p.value}</Text>
                      <View style={[s.podiumBar, { height: heights[i], backgroundColor: alpha(color, 0.15) }]}>
                        <Text style={[s.podiumRank, { color }]}>#{p.rank}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Rankings */}
            {rest.length > 0 && (
              <>
                <Text style={s.sectionTitle}>Full Rankings</Text>
                <View style={{ paddingHorizontal: spacing.lg }}>
                  {rest.map(r => (
                    <View key={r.userId} style={s.rankRow}>
                      <Text style={s.rankNumber}>#{r.rank}</Text>
                      <View style={[s.rankAvatar, { backgroundColor: alpha(palette.primary, 0.1) }]}>
                        <Text style={s.rankAvatarText}>{(r.name ?? '?').charAt(0)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.rankName}>{r.name}</Text>
                        {r.niche ? <Text style={s.rankNiche}>{r.niche}</Text> : null}
                      </View>
                      <Text style={s.rankValue}>{r.value}</Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </>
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
  catChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, marginRight: spacing.sm },
  catChipActive: { borderColor: palette.primary, backgroundColor: alpha(palette.primary, 0.08) },
  catText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  podiumRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', paddingHorizontal: spacing.xl, marginBottom: spacing.xl },
  podiumCol: { alignItems: 'center', flex: 1 },
  podiumAvatar: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  podiumAvatarText: { fontSize: 18, fontWeight: '800', color: palette.text },
  crown: { position: 'absolute', top: -16 },
  podiumName: { fontSize: 11, fontWeight: '700', color: palette.text },
  podiumHandle: { fontSize: 9, color: palette.textGhost },
  podiumValue: { fontSize: 14, fontWeight: '800', marginTop: spacing.xs },
  podiumBar: { width: '80%', borderTopLeftRadius: 8, borderTopRightRadius: 8, marginTop: spacing.sm, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: spacing.sm },
  podiumRank: { fontSize: 16, fontWeight: '900' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  rankNumber: { width: 28, fontSize: 12, fontWeight: '800', color: palette.textGhost },
  rankAvatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  rankAvatarText: { fontSize: 14, fontWeight: '700', color: palette.primary },
  rankName: { fontSize: 13, fontWeight: '600', color: palette.text },
  rankNiche: { fontSize: 10, color: palette.textDim },
  rankValue: { fontSize: 13, fontWeight: '700', color: palette.mint },
});

export default function LeaderboardScreen() {
  return <LeaderboardScreenContent />;
}
