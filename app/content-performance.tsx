import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const POSTS = [
  { id: '1', type: 'reel', title: 'Summer Morning Routine', platform: 'instagram', views: '2.4M', likes: '145K', comments: '3.2K', shares: '12K', engagement: '6.8%', rating: 'exceptional' },
  { id: '2', type: 'post', title: 'Nike Gear Unboxing', platform: 'instagram', views: '890K', likes: '65K', comments: '1.1K', shares: '2K', engagement: '7.6%', rating: 'good' },
  { id: '3', type: 'video', title: 'My Fitness Journey 2026', platform: 'youtube', views: '1.2M', likes: '88K', comments: '4.5K', shares: '8K', engagement: '8.4%', rating: 'great' },
  { id: '4', type: 'reel', title: 'Gym Fails Part 3', platform: 'instagram', views: '4.5M', likes: '320K', comments: '12K', shares: '45K', engagement: '8.3%', rating: 'exceptional' },
];

function ContentPerformanceScreenContent() {
  const router = useRouter();

  const getRatingColor = (rating: string) => {
    switch (rating) {
      case 'exceptional': return palette.mint;
      case 'great': return palette.primary;
      case 'good': return palette.amber;
      default: return palette.textDim;
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Content Performance</Text>
        <TouchableOpacity onPress={() => notReady('Filters')} style={s.backBtn}><Ionicons name="filter-outline" size={18} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Top Performer Highlight */}
        <Text style={s.sectionTitle}>Top Performer (Last 30 Days)</Text>
        <View style={s.highlightCard}>
          <LinearGradient colors={[alpha(palette.primary, 0.1), alpha(palette.bg, 0)]} style={StyleSheet.absoluteFill} />
          <View style={s.hlHeader}>
            <View style={s.hlIconWrap}><Ionicons name="flame" size={20} color={palette.danger} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.hlTitle}>Gym Fails Part 3</Text>
              <Text style={s.hlSubtitle}>Instagram Reel · Posted 12 days ago</Text>
            </View>
          </View>
          <View style={s.hlStats}>
            <View style={s.hlStatItem}><Text style={s.hlStatValue}>4.5M</Text><Text style={s.hlStatLabel}>Views</Text></View>
            <View style={s.hlStatItem}><Text style={s.hlStatValue}>320K</Text><Text style={s.hlStatLabel}>Likes</Text></View>
            <View style={s.hlStatItem}><Text style={s.hlStatValue}>45K</Text><Text style={s.hlStatLabel}>Shares</Text></View>
          </View>
        </View>

        {/* All Content List */}
        <View style={s.listHeader}>
          <Text style={s.sectionTitle}>All Content</Text>
          <View style={s.sortBtn}><Text style={s.sortText}>Recent</Text><Ionicons name="chevron-down" size={12} color={palette.textDim} /></View>
        </View>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {POSTS.map(post => (
            <View key={post.id} style={s.postCard}>
              <View style={s.postTop}>
                <Ionicons name={`logo-${post.platform}` as any} size={20} color={palette.text} />
                <View style={{ flex: 1, marginLeft: spacing.sm }}>
                  <Text style={s.postTitle} numberOfLines={1}>{post.title}</Text>
                  <Text style={s.postType}>{post.type.toUpperCase()}</Text>
                </View>
                <View style={[s.ratingBadge, { backgroundColor: alpha(getRatingColor(post.rating), 0.1) }]}>
                  <Text style={[s.ratingText, { color: getRatingColor(post.rating) }]}>{post.rating.toUpperCase()}</Text>
                </View>
              </View>
              <View style={s.postMetrics}>
                <View style={s.metricItem}><Ionicons name="eye-outline" size={14} color={palette.textDim} /><Text style={s.metricText}>{post.views}</Text></View>
                <View style={s.metricItem}><Ionicons name="heart-outline" size={14} color={palette.textDim} /><Text style={s.metricText}>{post.likes}</Text></View>
                <View style={s.metricItem}><Ionicons name="chatbubble-outline" size={14} color={palette.textDim} /><Text style={s.metricText}>{post.comments}</Text></View>
                <View style={s.metricItem}><Ionicons name="share-social-outline" size={14} color={palette.textDim} /><Text style={s.metricText}>{post.shares}</Text></View>
              </View>
              <View style={s.engagementRow}>
                <Text style={s.engagementLabel}>Engagement Rate</Text>
                <Text style={s.engagementValue}>{post.engagement}</Text>
              </View>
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
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md, marginTop: spacing.md },
  highlightCard: { marginHorizontal: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: alpha(palette.primary, 0.3), padding: spacing.lg, overflow: 'hidden' },
  hlHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg },
  hlIconWrap: { width: 40, height: 40, borderRadius: 12, backgroundColor: alpha(palette.danger, 0.1), alignItems: 'center', justifyContent: 'center' },
  hlTitle: { fontSize: 16, fontWeight: '700', color: palette.text },
  hlSubtitle: { fontSize: 11, color: palette.textDim, marginTop: 4 },
  hlStats: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing.md },
  hlStatItem: { alignItems: 'center' },
  hlStatValue: { fontSize: 20, fontWeight: '800', color: palette.text },
  hlStatLabel: { fontSize: 10, color: palette.textGhost, marginTop: 4, textTransform: 'uppercase' },
  listHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingRight: spacing.lg, marginTop: spacing.lg },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.surfaceRaised, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  sortText: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  postCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  postTop: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  postTitle: { fontSize: 14, fontWeight: '600', color: palette.text },
  postType: { fontSize: 10, color: palette.textGhost, marginTop: 2, letterSpacing: 0.5 },
  ratingBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm },
  ratingText: { fontSize: 9, fontWeight: '800' },
  postMetrics: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.md },
  metricItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metricText: { fontSize: 12, fontWeight: '600', color: palette.text },
  engagementRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceHigh, padding: spacing.md, borderRadius: radius.md },
  engagementLabel: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  engagementValue: { fontSize: 14, fontWeight: '800', color: palette.primary },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */
export default function ContentPerformanceScreen() {
  return (
    <FeatureGate feature="contentPerformance">
      <ContentPerformanceScreenContent />
    </FeatureGate>
  );
}
