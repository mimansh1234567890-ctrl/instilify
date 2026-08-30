import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

function AIInsightsScreenContent() {
  const router = useRouter();
  const [expandedInsight, setExpandedInsight] = useState<number | null>(0);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  const fetchInsights = async () => {
    try {
      setLoading(true);
      const res = await api.getAIInsights();
      setData(res);
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Failed to load insights', text2: e.message });
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    try {
      setLoading(true);
      await api.refreshAIInsights();
      await fetchInsights();
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Refresh failed', text2: e.message });
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      fetchInsights();
    }, [])
  );

  /* These read as the viewer's own score and last month's movement. The
     endpoint supplies them or nothing does — 87/Excellent/+4 was invented. */
  const summary = {
    score: typeof data?.score === 'number' ? data.score : null,
    label: data?.label ?? null,
    change: data?.change ?? null,
  };
  const insights: any[] = data?.insights ?? [];

  const priorityColors: Record<string, string> = { high: palette.danger, medium: palette.amber, low: palette.textDim };

  /**
   * Icon and colour come from `category`, which the endpoint actually sends.
   *
   * The card read `insight.color` and `insight.icon`. Neither is on
   * `CreatorInsight` — both existed only on the hardcoded fallback objects
   * that used to stand in for this data, and deleting those left the render
   * reaching for fields nothing supplies. `alpha(undefined, 0.12)` throws on
   * `hex.replace`, the screen crashed on open, and the error boundary sent
   * every visit to the home tab. It never rendered once after that change.
   */
  const CATEGORY: Record<string, { icon: any; color: string }> = {
    content: { icon: 'videocam-outline', color: palette.brand },
    growth: { icon: 'trending-up-outline', color: palette.primaryLight },
    monetization: { icon: 'cash-outline', color: palette.brandStrong },
    engagement: { icon: 'heart-outline', color: palette.amber },
    platform: { icon: 'apps-outline', color: palette.textMuted },
  };
  const look = (i: any) => CATEGORY[i?.category] ?? { icon: 'bulb-outline', color: palette.brand };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>AI Insights</ScreenTitle>
        <PressableScale onPress={handleRefresh} style={s.backBtn} hitSlop={4} accessibilityLabel="Refresh insights"><Ionicons name="refresh" size={18} color={palette.text} /></PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* AI Score — only when the endpoint measured one. */}
        {summary.score !== null && (
        <View style={s.scoreCard}>
          <LinearGradient colors={[alpha(palette.brand, 0.10), alpha(palette.brandStrong, 0.08)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.scoreGrad}>
            <View style={s.scoreCircle}>
              <Text style={s.scoreValue}>{summary.score}</Text>
              <Text style={s.scoreMax}>/100</Text>
            </View>
            <View>
              {!!summary.label && <Text style={s.scoreLabel}>{summary.label}</Text>}
              {!!summary.change && <Text style={s.scoreChange}>{summary.change}</Text>}
              {/* The response says which it is. Calling generic best-practice advice
                  "Powered by Instilify AI" is the same claim as a fabricated
                  number: it tells the reader this was derived from them. */}
              <Text style={s.scorePowered}>
                {data?.source === 'ai' ? 'Generated for your account' : 'General guidance'}
              </Text>
            </View>
          </LinearGradient>
        </View>
        )}

        {/* Insights */}
        {/* Follows the same flag as the line above it. The card overhead
            correctly says "General guidance" when nothing generated these for
            this account, and then this header called them personalised
            anyway — one screen making both claims at once. */}
        <Text style={s.sectionTitle}>
          {data?.source === 'ai' ? 'Personalized Recommendations' : 'Where to start'}
        </Text>
        {insights.length === 0 && !loading && (
          <View style={s.emptyWrap}>
            <Ionicons name="bulb-outline" size={36} color={palette.textGhost} />
            <Text style={s.emptyTitle}>No recommendations right now</Text>
            <Text style={s.emptyText}>Pull to refresh, or check back once you have campaign activity.</Text>
          </View>
        )}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {insights.map((insight: any, i: number) => (
            <PressableScale scale={false} key={i} onPress={() => setExpandedInsight(expandedInsight === i ? null : i)} style={s.insightCard}>
              <View style={s.insightTop}>
                <View style={[s.insightIcon, { backgroundColor: alpha(look(insight).color, 0.12) }]}>
                  <Ionicons name={look(insight).icon} size={18} color={look(insight).color} />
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
                    <Ionicons name="flash" size={12} color={palette.textMuted} />
                    <Text style={s.impactText}>{insight.impact}</Text>
                  </View>
                  {/* "Apply This Insight" reported the insight had been added
                      to your action items. There are no action items anywhere
                      in the product, and nothing was written. The detail above
                      is the whole of what this can offer. */}
                </View>
              )}
            </PressableScale>
          ))}
        </View>

        {/* AI Chat CTA */}
        <PressableScale onPress={() => router.push('/ai-assistant')} style={s.chatCTA}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.chatCTAGrad}>
            <Ionicons name="sparkles" size={20} color={palette.onPrimary} />
            <View>
              <Text style={s.chatCTATitle}>Ask AI Anything</Text>
              <Text style={s.chatCTADesc}>Get personalized advice about your content strategy</Text>
            </View>
            <Ionicons name="arrow-forward" size={16} color={palette.onPrimary} />
          </LinearGradient>
        </PressableScale>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  scoreCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg, borderWidth: 1, borderColor: alpha(palette.primary, 0.15) },
  scoreGrad: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl, padding: spacing.xl },
  scoreCircle: { width: 80, height: 80, borderRadius: 40, borderWidth: 3, borderColor: palette.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 2 },
  scoreValue: { fontSize: 28, fontWeight: '900', color: palette.text },
  scoreMax: { fontSize: 12, color: palette.textDim, fontWeight: '600', marginTop: spacing.sm },
  scoreLabel: { fontSize: 18, fontWeight: '800', color: palette.text },
  scoreChange: { fontSize: 12, color: palette.mint, fontWeight: '600', marginTop: 2 },
  scorePowered: { fontSize: 9, color: palette.textGhost, marginTop: 6 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  emptyWrap: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  emptyText: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  insightCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  insightTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  insightIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  insightTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  insightTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  priorityDot: { width: 6, height: 6, borderRadius: 3 },
  insightSubtitle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  insightExpanded: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  insightDetail: { fontSize: 12, color: palette.textMuted, lineHeight: 19 },
  impactBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.md, padding: spacing.sm, backgroundColor: alpha(palette.mint, 0.06), borderRadius: radius.md },
  impactText: { fontSize: 11, color: palette.textMuted, fontWeight: '700' },
  actionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.md, paddingVertical: 10, borderRadius: radius.md, backgroundColor: alpha(palette.primary, 0.08) },
  actionBtnText: { fontSize: 12, fontWeight: '700', color: palette.primary },
  chatCTA: { marginHorizontal: spacing.lg, marginTop: spacing.xl, borderRadius: radius.xl, overflow: 'hidden' },
  chatCTAGrad: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.xl, borderRadius: radius.xl },
  chatCTATitle: { fontSize: 15, fontWeight: '700', color: palette.onPrimary },
  chatCTADesc: { fontSize: 10, color: 'rgba(255,255,255,0.6)', marginTop: 2 },
});

export default function AIInsightsScreen() {
  return (
          <AIInsightsScreenContent />
  );
}
