import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

function LeaderboardScreenContent() {
  const router = useRouter();
  const [category, setCategory] = useState<'earnings' | 'engagement' | 'growth' | 'campaigns'>('earnings');

  const topThree = [
    { rank: 2, name: 'Rahul Tech', handle: '@rahultech', value: '₹32L', avatar: 'R', color: '#C0C0C0' },
    { rank: 1, name: 'Priya Sharma', handle: '@priyasharma', value: '₹45L', avatar: 'P', color: palette.amber },
    { rank: 3, name: 'Meera Styles', handle: '@meerastyles', value: '₹28L', avatar: 'M', color: '#CD7F32' },
  ];

  const rest = [
    { rank: 4, name: 'Arjun Fitness', value: '₹24L', change: '+2', niche: 'Fitness' },
    { rank: 5, name: 'Sneha Beauty', value: '₹21L', change: '-1', niche: 'Beauty' },
    { rank: 6, name: 'Vikram Travel', value: '₹19L', change: '+5', niche: 'Travel' },
    { rank: 7, name: 'Anita Food', value: '₹17L', change: '0', niche: 'Food' },
    { rank: 8, name: 'Deepak Gaming', value: '₹15L', change: '+3', niche: 'Gaming' },
    { rank: 9, name: 'Kavita Lifestyle', value: '₹14L', change: '-2', niche: 'Lifestyle' },
    { rank: 10, name: 'Ravi Music', value: '₹12L', change: '+1', niche: 'Music' },
  ];

  const categories = [
    { key: 'earnings' as const, label: 'Earnings', icon: 'cash' },
    { key: 'engagement' as const, label: 'Engagement', icon: 'heart' },
    { key: 'growth' as const, label: 'Growth', icon: 'trending-up' },
    { key: 'campaigns' as const, label: 'Campaigns', icon: 'megaphone' },
  ];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Leaderboard</Text>
        <TouchableOpacity onPress={() => notReady('Calendar')} style={s.backBtn}><Ionicons name="calendar-outline" size={18} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Categories */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, marginBottom: spacing.xl }}>
          {categories.map(c => (
            <TouchableOpacity key={c.key} onPress={() => setCategory(c.key)} style={[s.catChip, category === c.key && s.catChipActive]}>
              <Ionicons name={c.icon as any} size={14} color={category === c.key ? palette.primary : palette.textDim} />
              <Text style={[s.catText, category === c.key && { color: palette.primary }]}>{c.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Podium */}
        <View style={s.podiumRow}>
          {topThree.map((p, i) => {
            const heights = [100, 130, 80];
            return (
              <View key={p.rank} style={[s.podiumCol, { marginTop: i === 1 ? 0 : 30 }]}>
                <View style={[s.podiumAvatar, { borderColor: p.color }]}>
                  <Text style={s.podiumAvatarText}>{p.avatar}</Text>
                  {p.rank === 1 && <Text style={s.crown}>👑</Text>}
                </View>
                <Text style={s.podiumName} numberOfLines={1}>{p.name}</Text>
                <Text style={s.podiumHandle}>{p.handle}</Text>
                <Text style={[s.podiumValue, { color: p.color }]}>{p.value}</Text>
                <View style={[s.podiumBar, { height: heights[i], backgroundColor: alpha(p.color, 0.15) }]}>
                  <Text style={[s.podiumRank, { color: p.color }]}>#{p.rank}</Text>
                </View>
              </View>
            );
          })}
        </View>

        {/* Your Position */}
        <View style={s.yourPosition}>
          <LinearGradient colors={['rgba(0,212,255,0.06)', 'rgba(168,85,247,0.06)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.yourPositionGrad}>
            <View style={s.yourRank}><Text style={s.yourRankText}>#1</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={s.yourName}>You (Priya Sharma)</Text>
              <Text style={s.yourValue}>₹45L this year</Text>
            </View>
            <View style={s.yourBadge}><Text style={s.yourBadgeText}>🏆 #1</Text></View>
          </LinearGradient>
        </View>

        {/* Rankings */}
        <Text style={s.sectionTitle}>Full Rankings</Text>
        <View style={{ paddingHorizontal: spacing.lg }}>
          {rest.map(r => (
            <View key={r.rank} style={s.rankRow}>
              <Text style={s.rankNumber}>#{r.rank}</Text>
              <View style={[s.rankAvatar, { backgroundColor: alpha(palette.primary, 0.1) }]}>
                <Text style={s.rankAvatarText}>{r.name.charAt(0)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.rankName}>{r.name}</Text>
                <Text style={s.rankNiche}>{r.niche}</Text>
              </View>
              <Text style={s.rankValue}>{r.value}</Text>
              <Text style={[s.rankChange, { color: r.change.startsWith('+') ? palette.mint : r.change.startsWith('-') ? palette.danger : palette.textGhost }]}>{r.change === '0' ? '—' : r.change}</Text>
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
  catChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, marginRight: spacing.sm },
  catChipActive: { borderColor: palette.primary, backgroundColor: alpha(palette.primary, 0.08) },
  catText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  podiumRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', paddingHorizontal: spacing.xl, marginBottom: spacing.xl },
  podiumCol: { alignItems: 'center', flex: 1 },
  podiumAvatar: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  podiumAvatarText: { fontSize: 18, fontWeight: '800', color: palette.text },
  crown: { position: 'absolute', top: -16, fontSize: 18 },
  podiumName: { fontSize: 11, fontWeight: '700', color: palette.text },
  podiumHandle: { fontSize: 9, color: palette.textGhost },
  podiumValue: { fontSize: 14, fontWeight: '800', marginTop: 4 },
  podiumBar: { width: '80%', borderTopLeftRadius: 8, borderTopRightRadius: 8, marginTop: spacing.sm, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: spacing.sm },
  podiumRank: { fontSize: 16, fontWeight: '900' },
  yourPosition: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', borderWidth: 1, borderColor: alpha(palette.primary, 0.15), marginBottom: spacing.lg },
  yourPositionGrad: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  yourRank: { width: 36, height: 36, borderRadius: 18, backgroundColor: alpha(palette.primary, 0.15), alignItems: 'center', justifyContent: 'center' },
  yourRankText: { fontSize: 14, fontWeight: '800', color: palette.primary },
  yourName: { fontSize: 14, fontWeight: '700', color: palette.text },
  yourValue: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  yourBadge: { backgroundColor: alpha(palette.amber, 0.12), paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  yourBadgeText: { fontSize: 11, fontWeight: '700' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  rankNumber: { width: 28, fontSize: 12, fontWeight: '800', color: palette.textGhost },
  rankAvatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  rankAvatarText: { fontSize: 14, fontWeight: '700', color: palette.primary },
  rankName: { fontSize: 13, fontWeight: '600', color: palette.text },
  rankNiche: { fontSize: 10, color: palette.textDim },
  rankValue: { fontSize: 13, fontWeight: '700', color: palette.mint },
  rankChange: { width: 28, fontSize: 11, fontWeight: '700', textAlign: 'right' },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */
export default function LeaderboardScreen() {
  return (
    <FeatureGate feature="leaderboard">
      <LeaderboardScreenContent />
    </FeatureGate>
  );
}
