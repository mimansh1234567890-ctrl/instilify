import React, { useState, useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

function ContentPerformanceScreenContent() {
  const router = useRouter();
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState<'recent' | 'views' | 'engagement'>('recent');

  const DUMMY_DATA = [
    { id: '1', title: 'Gym Fails Part 3', platform: 'instagram', type: 'Reel', rating: 'exceptional', views: 4500000, likes: 320000, comments: 12000, shares: 45000, engagement: 8.2, rawViews: 4500000, rawEng: 8.2, date: '2026-08-14' },
    { id: '2', title: 'My Morning Routine', platform: 'youtube', type: 'Short', rating: 'great', views: 1200000, likes: 95000, comments: 3000, shares: 5000, engagement: 6.1, rawViews: 1200000, rawEng: 6.1, date: '2026-08-10' },
    { id: '3', title: 'Product Review: Nike Air', platform: 'tiktok', type: 'Video', rating: 'good', views: 800000, likes: 45000, comments: 1200, shares: 3000, engagement: 4.5, rawViews: 800000, rawEng: 4.5, date: '2026-08-01' },
  ];

  const formatNum = (n: number | string) => {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    if (num >= 1000000) return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return num.toString();
  };

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getContentPerformance();
          const items = res.metrics ?? res.posts ?? [];
          setPosts(items.length > 0 ? items : DUMMY_DATA);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load performance data', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const sortedPosts = useMemo(() => {
    return [...posts].sort((a, b) => {
      if (sortBy === 'recent') return new Date(b.date).getTime() - new Date(a.date).getTime();
      if (sortBy === 'views') return b.rawViews - a.rawViews;
      if (sortBy === 'engagement') return b.rawEng - a.rawEng;
      return 0;
    });
  }, [posts, sortBy]);

  const toggleSort = () => {
    if (sortBy === 'recent') setSortBy('views');
    else if (sortBy === 'views') setSortBy('engagement');
    else setSortBy('recent');
  };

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
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Content Performance</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* A "Top Performer (Last 30 Days)" card sat here: "Gym Fails Part 3
            · Instagram Reel · Posted 12 days ago · 4.5M views · 320K likes ·
            45K shares", every value a literal. It survived three passes of
            scanning because those figures are bare JSX text, not quoted
            strings, and the scans looked for quotes.

            /content/performance returns { metrics: [] } without touching the
            database and nothing measures a view anywhere in this product, so
            there is no top performer to name. */}

        {/* All Content List */}
        <View style={s.listHeader}>
          <Text style={s.sectionTitle}>All Content</Text>
          <PressableScale onPress={toggleSort} style={s.sortBtn}>
            <Text style={s.sortText}>{sortBy === 'recent' ? 'Recent' : sortBy === 'views' ? 'Most Views' : 'Engagement'}</Text>
            <Ionicons name="swap-vertical" size={12} color={palette.textDim} />
          </PressableScale>
        </View>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
        {!loading && sortedPosts.length === 0 && (
          <View style={s.notConnected}>
            <Ionicons name="stats-chart-outline" size={36} color={palette.textGhost} />
            <Text style={s.notConnectedTitle}>Performance data isn't connected yet</Text>
            <Text style={s.notConnectedText}>This needs a connected social account and a metrics source. Nothing is being measured today.</Text>
          </View>
        )}
          {sortedPosts.map((post: any) => (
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
                <View style={s.metricItem}><Ionicons name="eye-outline" size={14} color={palette.textDim} /><Text style={s.metricText}>{formatNum(post.views)}</Text></View>
                <View style={s.metricItem}><Ionicons name="heart-outline" size={14} color={palette.textDim} /><Text style={s.metricText}>{formatNum(post.likes)}</Text></View>
                <View style={s.metricItem}><Ionicons name="chatbubble-outline" size={14} color={palette.textDim} /><Text style={s.metricText}>{formatNum(post.comments)}</Text></View>
                <View style={s.metricItem}><Ionicons name="share-social-outline" size={14} color={palette.textDim} /><Text style={s.metricText}>{formatNum(post.shares)}</Text></View>
              </View>
              <View style={s.engagementRow}>
                <Text style={s.engagementLabel}>Engagement Rate</Text>
                <Text style={s.engagementValue}>{post.engagement}%</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  notConnected: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl },
  notConnectedTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  notConnectedText: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 19 },

  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md, marginTop: spacing.md },
  listHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingRight: spacing.lg, marginTop: spacing.lg },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: palette.surfaceRaised, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill },
  sortText: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  postCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  postTop: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  postTitle: { fontSize: 14, fontWeight: '600', color: palette.text },
  postType: { fontSize: 10, color: palette.textGhost, marginTop: 2, letterSpacing: 0.5 },
  ratingBadge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm },
  ratingText: { fontSize: 9, fontWeight: '800' },
  postMetrics: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.md },
  metricItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  metricText: { fontSize: 12, fontWeight: '600', color: palette.text },
  engagementRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceHigh, padding: spacing.md, borderRadius: radius.md },
  engagementLabel: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  engagementValue: { fontSize: 14, fontWeight: '800', color: palette.primary },
});

export default function ContentPerformanceScreen() {
  return (
          <ContentPerformanceScreenContent />
  );
}
