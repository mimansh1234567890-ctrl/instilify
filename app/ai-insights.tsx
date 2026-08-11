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

function AIInsightsScreenContent() {
  const router = useRouter();
  const [expandedInsight, setExpandedInsight] = useState<number | null>(0);

  const summary = { score: 87, label: 'Excellent', change: '+4 from last month' };
  const insights = [
    { priority: 'high', icon: 'trending-up', color: palette.mint, title: 'Double Down on Reels', subtitle: 'Your Reels get 3.2x more engagement than carousels', detail: 'Your last 10 Reels averaged 8.9% engagement vs 2.8% for carousel posts. Recommendation: Shift 70% of content to Reels format. Optimal length: 22-35 seconds based on your completion rates.', impact: 'Est. +15K followers/month' },
    { priority: 'high', icon: 'time', color: palette.amber, title: 'Post at 7:30 PM IST', subtitle: 'Your audience is most active between 7-9 PM', detail: 'Analysis of your last 90 posts shows 7:30 PM IST gets 42% higher reach than your current average posting time of 2 PM. Your top 5 performing posts were all published between 6:45-8:15 PM.', impact: 'Est. +22% reach' },
    { priority: 'medium', icon: 'people', color: palette.primary, title: 'Expand to YouTube Shorts', subtitle: '34% of your IG audience also watches YouTube', detail: 'Cross-platform analysis shows significant audience overlap. Your content style (fashion + fitness) performs well on YouTube Shorts. Top 3 competitors in your niche average 180K views/Short.', impact: 'Est. 50K new subs in 6 months' },
    { priority: 'medium', icon: 'pricetag', color: palette.pink, title: 'Increase Your Rates by 25%', subtitle: 'You\'re undercharging vs creators with similar metrics', detail: 'Creators with 1-1.5M followers and 8%+ engagement charge an average of ₹35-40K per Reel. You\'re currently at ₹25K. Your audience quality score (92/100) supports premium pricing.', impact: 'Est. +₹4.5L/year revenue' },
    { priority: 'low', icon: 'chatbubble', color: palette.blue, title: 'Reply to Top Comments', subtitle: 'Replying to top 5 comments boosts engagement by 18%', detail: 'Posts where you replied to comments within the first hour received 18% more follow-on engagement. Focus on replying to the first 5 comments to trigger the algorithm.', impact: 'Est. +1.2% engagement' },
    { priority: 'low', icon: 'calendar', color: palette.textDim, title: 'Maintain Consistency', subtitle: 'Your best months had 4-5 posts/week', detail: 'You averaged 3 posts/week this month, down from 5. Your follower growth correlates directly with posting frequency. Consistent creators grow 2.3x faster.', impact: 'Est. +8K followers/month' },
  ];

  const priorityColors: Record<string, string> = { high: palette.danger, medium: palette.amber, low: palette.textDim };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>AI Insights</Text>
        <TouchableOpacity onPress={() => notReady('Refresh')} style={s.backBtn}><Ionicons name="refresh" size={18} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* AI Score */}
        <View style={s.scoreCard}>
          <LinearGradient colors={['rgba(0,212,255,0.08)', 'rgba(168,85,247,0.08)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.scoreGrad}>
            <View style={s.scoreCircle}>
              <Text style={s.scoreValue}>{summary.score}</Text>
              <Text style={s.scoreMax}>/100</Text>
            </View>
            <View>
              <Text style={s.scoreLabel}>{summary.label}</Text>
              <Text style={s.scoreChange}>{summary.change}</Text>
              <Text style={s.scorePowered}>Powered by Instilify AI</Text>
            </View>
          </LinearGradient>
        </View>

        {/* Insights */}
        <Text style={s.sectionTitle}>Personalized Recommendations</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {insights.map((insight, i) => (
            <TouchableOpacity key={i} onPress={() => setExpandedInsight(expandedInsight === i ? null : i)} style={s.insightCard} activeOpacity={0.7}>
              <View style={s.insightTop}>
                <View style={[s.insightIcon, { backgroundColor: alpha(insight.color, 0.12) }]}>
                  <Ionicons name={insight.icon as any} size={18} color={insight.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={s.insightTitleRow}>
                    <Text style={s.insightTitle}>{insight.title}</Text>
                    <View style={[s.priorityDot, { backgroundColor: priorityColors[insight.priority] }]} />
                  </View>
                  <Text style={s.insightSubtitle}>{insight.subtitle}</Text>
                </View>
                <Ionicons name={expandedInsight === i ? 'chevron-up' : 'chevron-down'} size={16} color={palette.textDim} />
              </View>

              {expandedInsight === i && (
                <View style={s.insightExpanded}>
                  <Text style={s.insightDetail}>{insight.detail}</Text>
                  <View style={s.impactBadge}>
                    <Ionicons name="flash" size={12} color={palette.mint} />
                    <Text style={s.impactText}>{insight.impact}</Text>
                  </View>
                  <TouchableOpacity onPress={() => notReady('Apply This Insight')} style={s.actionBtn}>
                    <Text style={s.actionBtnText}>Apply This Insight</Text>
                    <Ionicons name="arrow-forward" size={14} color={palette.primary} />
                  </TouchableOpacity>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </View>

        {/* AI Chat CTA */}
        <TouchableOpacity onPress={() => notReady('AI assist')} style={s.chatCTA}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.chatCTAGrad}>
            <Ionicons name="sparkles" size={20} color="#fff" />
            <View>
              <Text style={s.chatCTATitle}>Ask AI Anything</Text>
              <Text style={s.chatCTADesc}>Get personalized advice about your content strategy</Text>
            </View>
            <Ionicons name="arrow-forward" size={16} color="#fff" />
          </LinearGradient>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  scoreCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg, borderWidth: 1, borderColor: alpha(palette.primary, 0.15) },
  scoreGrad: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl, padding: spacing.xl },
  scoreCircle: { width: 80, height: 80, borderRadius: 40, borderWidth: 3, borderColor: palette.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 2 },
  scoreValue: { fontSize: 28, fontWeight: '900', color: palette.text },
  scoreMax: { fontSize: 12, color: palette.textDim, fontWeight: '600', marginTop: 8 },
  scoreLabel: { fontSize: 18, fontWeight: '800', color: palette.text },
  scoreChange: { fontSize: 12, color: palette.mint, fontWeight: '600', marginTop: 2 },
  scorePowered: { fontSize: 9, color: palette.textGhost, marginTop: 6 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  insightCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  insightTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  insightIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  insightTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  insightTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  priorityDot: { width: 6, height: 6, borderRadius: 3 },
  insightSubtitle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  insightExpanded: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  insightDetail: { fontSize: 12, color: palette.textMuted, lineHeight: 19 },
  impactBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.md, padding: spacing.sm, backgroundColor: alpha(palette.mint, 0.06), borderRadius: radius.md },
  impactText: { fontSize: 11, color: palette.mint, fontWeight: '700' },
  actionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.md, paddingVertical: 10, borderRadius: radius.md, backgroundColor: alpha(palette.primary, 0.08) },
  actionBtnText: { fontSize: 12, fontWeight: '700', color: palette.primary },
  chatCTA: { marginHorizontal: spacing.lg, marginTop: spacing.xl, borderRadius: radius.xl, overflow: 'hidden' },
  chatCTAGrad: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.xl, borderRadius: radius.xl },
  chatCTATitle: { fontSize: 15, fontWeight: '700', color: '#fff' },
  chatCTADesc: { fontSize: 10, color: 'rgba(255,255,255,0.6)', marginTop: 2 },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */
export default function AIInsightsScreen() {
  return (
    <FeatureGate feature="ai">
      <AIInsightsScreenContent />
    </FeatureGate>
  );
}
