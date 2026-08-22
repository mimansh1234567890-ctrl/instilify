import { FeatureGate } from '@/components/FeatureGate';
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { shareText } from '@/lib/actions';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';

const { width, height: screenHeight } = Dimensions.get('window');

function CreatorWrappedScreenContent() {
  const router = useRouter();
  const [slide, setSlide] = useState(0);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getCreatorWrapped();
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load Wrapped', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const slides = data?.slides || [
    {
      bg: ['#0f0f23', '#1a0a2e'] as [string, string],
      title: 'Your 2026',
      subtitle: 'WRAPPED',
      content: 'A year of incredible growth.\nLet\'s relive your journey.',
      icon: '✨',
    },
    {
      bg: ['#0a1628', '#0d2b45'] as [string, string],
      title: '₹18.4 Lakhs',
      subtitle: 'TOTAL EARNINGS',
      content: "That's 142% more than last year.\nYou're in the top 5% of creators in India.",
      icon: '💰',
      detail: { label: 'More than', value: '95%', sub: 'of creators' },
    },
    {
      bg: ['#1a0a2e', '#2d1053'] as [string, string],
      title: '1.24 Million',
      subtitle: 'FOLLOWERS',
      content: 'You gained 248K new followers this year.\nThat\'s 680 new fans every single day.',
      icon: '👥',
      detail: { label: 'Daily growth', value: '680', sub: 'new followers' },
    },
    {
      bg: ['#0f2318', '#0a3d1f'] as [string, string],
      title: '47 Campaigns',
      subtitle: 'COMPLETED',
      content: 'You worked with 23 different brands.\nYour completion rate was 98.2%.',
      icon: '🎯',
      detail: { label: 'Success rate', value: '98.2%', sub: 'completion' },
    },
    {
      bg: ['#2d1a0a', '#4d2e0f'] as [string, string],
      title: '892K Views',
      subtitle: 'BEST REEL',
      content: '"Summer Fitness Challenge" for Nike India\nwas your most viral content this year.',
      icon: '🔥',
      detail: { label: 'Engagement', value: '12.4%', sub: 'rate' },
    },
    {
      bg: ['#1a0a28', '#3d0f4d'] as [string, string],
      title: '8.2% Avg',
      subtitle: 'ENGAGEMENT',
      content: 'Your audience loves your content.\nIndustry average is only 3.1%.',
      icon: '❤️',
      detail: { label: 'vs Industry', value: '2.6x', sub: 'above average' },
    },
    {
      bg: ['#0f0f23', '#1a1a2e'] as [string, string],
      title: 'Top Niche',
      subtitle: 'FASHION & FITNESS',
      content: '62% of your content was in Fashion.\n28% was Fitness. You\'re a dual-niche expert.',
      icon: '👗',
    },
    {
      bg: ['#0a1e28', '#0d3545'] as [string, string],
      title: '2027 Goals',
      subtitle: 'SET BY AI',
      content: 'Based on your trajectory:\n• ₹35L revenue target\n• 2M followers\n• YouTube expansion\n• Brand ambassador deals',
      icon: '🚀',
    },
  ];

  if (!slides || slides.length === 0) return null;

  const current = slides[slide];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }} edges={['top']}>
      <LinearGradient colors={current.bg} style={StyleSheet.absoluteFill} />

      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={s.closeBtn}>
          <Ionicons name="close" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={s.progressBar}>
          {slides.map((_: any, i: number) => (
            <View key={i} style={[s.progressDot, i === slide && s.progressDotActive, i < slide && s.progressDotDone]} />
          ))}
        </View>
        <TouchableOpacity onPress={() => shareText('Check this out on Instilify')} style={s.closeBtn}>
          <Ionicons name="share-outline" size={18} color="#fff" />
        </TouchableOpacity>
      </View>

      <View style={s.slideContent}>
        <Text style={s.slideIcon}>{current.icon}</Text>
        <Text style={s.slideSubtitle}>{current.subtitle}</Text>
        <Text style={s.slideTitle}>{current.title}</Text>
        <Text style={s.slideText}>{current.content}</Text>

        {current.detail && (
          <View style={s.detailCard}>
            <Text style={s.detailLabel}>{current.detail.label}</Text>
            <Text style={s.detailValue}>{current.detail.value}</Text>
            <Text style={s.detailSub}>{current.detail.sub}</Text>
          </View>
        )}
      </View>

      <View style={s.navRow}>
        <TouchableOpacity onPress={() => setSlide(Math.max(0, slide - 1))} style={[s.navBtn, slide === 0 && { opacity: 0.3 }]} disabled={slide === 0}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={s.slideCounter}>{slide + 1} / {slides.length}</Text>
        <TouchableOpacity onPress={() => setSlide(Math.min(slides.length - 1, slide + 1))} style={[s.navBtn, slide === slides.length - 1 && { opacity: 0.3 }]} disabled={slide === slides.length - 1}>
          <Ionicons name="chevron-forward" size={24} color="#fff" />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  progressBar: { flexDirection: 'row', gap: 3, flex: 1, marginHorizontal: spacing.md },
  progressDot: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.15)' },
  progressDotActive: { backgroundColor: '#fff' },
  progressDotDone: { backgroundColor: 'rgba(255,255,255,0.5)' },
  slideContent: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.xl * 2 },
  slideIcon: { fontSize: 48, marginBottom: spacing.lg },
  slideSubtitle: { fontSize: 11, fontWeight: '800', color: 'rgba(255,255,255,0.5)', letterSpacing: 4, marginBottom: spacing.sm },
  slideTitle: { fontSize: 36, fontWeight: '900', color: '#fff', textAlign: 'center', lineHeight: 42 },
  slideText: { fontSize: 14, color: 'rgba(255,255,255,0.6)', textAlign: 'center', lineHeight: 22, marginTop: spacing.lg },
  detailCard: { marginTop: spacing.xl, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.xl, padding: spacing.xl, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', width: '60%' },
  detailLabel: { fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1 },
  detailValue: { fontSize: 42, fontWeight: '900', color: '#fff', marginVertical: spacing.sm },
  detailSub: { fontSize: 12, color: 'rgba(255,255,255,0.5)' },
  navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingBottom: spacing.xl },
  navBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  slideCounter: { fontSize: 12, color: 'rgba(255,255,255,0.4)', fontWeight: '600' },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */

export default function CreatorWrappedScreen() {
  return (
    <FeatureGate feature="creatorWrapped">
      <CreatorWrappedScreenContent />
    </FeatureGate>
  );
}
