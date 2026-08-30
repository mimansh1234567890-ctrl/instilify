import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { shareText } from '@/lib/actions';
import { fromMinor, moneyShort } from '@/lib/money';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

const { width, height: screenHeight } = Dimensions.get('window');

/** One step warmer than `surfaceHigh`, for the slides that need a third depth. */
const SLIDE_DEEP = '#3A2419';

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

  /**
   * Built from what the server actually measured.
   *
   * `getCreatorWrapped` returns year, applicationsSubmitted, dealsCompleted,
   * totalEarnings (paise), contentCreated, milestonesDelivered, avgRating,
   * totalReviews, topNiches, topPlatforms. It has never returned `slides`, so
   * the old `data?.slides || [...]` fallback was the only thing that ever
   * rendered: ₹18.4 Lakhs, 1.24 million followers, a viral Reel for Nike
   * India — none of it the viewer's, all of it on a screen with a share
   * button. A slide now appears only when its number exists.
   */
  const slides = React.useMemo(() => {
    if (!data) return [];
    const year = data.year ?? new Date().getFullYear();
    const earned = fromMinor(Number(data.totalEarnings ?? 0));
    /* The intro is a cover, not a slide of its own: pushing it first meant
       `slides` was never empty, so the "Nothing to wrap yet" state below could
       never render. An account with no activity got a single card reading
       "Everything you did on Instilify this year" over nothing, with a share
       button on it. Found by opening the screen on a fresh account. */
    const out: any[] = [];

    if (earned > 0) out.push({
      bg: [palette.surfaceRaised, SLIDE_DEEP] as [string, string],
      title: moneyShort(earned),
      subtitle: 'RELEASED FROM ESCROW',
      content: `Across ${data.dealsCompleted} completed ${data.dealsCompleted === 1 ? 'deal' : 'deals'}.`,
      icon: 'cash-outline' as const,
    });

    if (data.applicationsSubmitted > 0) out.push({
      bg: [palette.bg, palette.surfaceHigh] as [string, string],
      title: String(data.applicationsSubmitted),
      subtitle: data.applicationsSubmitted === 1 ? 'CAMPAIGN APPLIED TO' : 'CAMPAIGNS APPLIED TO',
      content: `${data.dealsCompleted} of them finished.`,
      icon: 'send-outline' as const,
    });

    if (data.contentCreated > 0) out.push({
      bg: [palette.surface, SLIDE_DEEP] as [string, string],
      title: String(data.contentCreated),
      subtitle: data.contentCreated === 1 ? 'PIECE OF CONTENT' : 'PIECES OF CONTENT',
      content: `${data.milestonesDelivered} ${data.milestonesDelivered === 1 ? 'milestone' : 'milestones'} delivered.`,
      icon: 'videocam-outline' as const,
    });

    if (data.totalReviews > 0) out.push({
      bg: [palette.surfaceRaised, palette.surfaceHigh] as [string, string],
      title: `${data.avgRating}★`,
      subtitle: 'AVERAGE RATING',
      content: `From ${data.totalReviews} ${data.totalReviews === 1 ? 'review' : 'reviews'}.`,
      icon: 'star-outline' as const,
    });

    if (data.topNiches?.length) out.push({
      bg: [palette.bg, SLIDE_DEEP] as [string, string],
      title: data.topNiches[0]?.niche ?? data.topNiches[0],
      subtitle: 'YOUR TOP NICHE',
      content: data.topPlatforms?.length
        ? `Mostly on ${data.topPlatforms[0]?.platform ?? data.topPlatforms[0]}.`
        : 'Where most of your work landed.',
      icon: 'pricetag-outline' as const,
    });

    if (out.length === 0) return [];

    return [
      {
        bg: [palette.bg, palette.surfaceRaised] as [string, string],
        title: `Your ${year}`,
        subtitle: 'WRAPPED',
        content: `${out.length} ${out.length === 1 ? 'thing' : 'things'} worth remembering.`,
        icon: 'sparkles-outline' as const,
      },
      ...out,
    ];
  }, [data]);

  /* `loading` was set on every fetch and never read: while the request was in
     flight, and after any failure, `slides` was empty and the screen returned
     null — a black rectangle with no way to tell waiting from broken. */
  if (loading || slides.length === 0) {
    return (
      <SafeAreaView style={s.stateWrap} edges={['top']}>
        <ScreenTitle hidden>Your year on Instilify</ScreenTitle>
        <View style={s.topBar}>
          <PressableScale onPress={() => router.back()} style={s.closeBtn} accessibilityLabel="Close">
            <Ionicons name="close" size={22} color="#fff" />
          </PressableScale>
          <View style={{ flex: 1 }} />
          {/* A spacer, so the close button stays left-aligned — sized like the
              button but without its fill, which rendered as an empty grey disc
              where a control should be. */}
          <View style={{ width: 36, height: 36 }} />
        </View>
        <View style={s.stateBody}>
          {loading ? (
            <>
              <Loading color={palette.brand} />
              <Text style={s.stateText}>Putting your year together…</Text>
            </>
          ) : (
            <>
              <Ionicons name="calendar-outline" size={40} color={palette.textGhost} />
              <Text style={s.stateTitle}>Nothing to wrap yet</Text>
              <Text style={s.stateText}>
                Finish a campaign and your year starts filling in here.
              </Text>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }


  const current = slides[slide];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }} edges={['top']}>
      <ScreenTitle hidden>Your year on Instilify</ScreenTitle>
      <LinearGradient colors={current.bg} style={StyleSheet.absoluteFill} />

      <View style={s.topBar}>
        <PressableScale onPress={() => router.back()} style={s.closeBtn} accessibilityLabel="Close">
          <Ionicons name="close" size={22} color="#fff" />
        </PressableScale>
        <View style={s.progressBar}>
          {slides.map((_: any, i: number) => (
            <View key={i} style={[s.progressDot, i === slide && s.progressDotActive, i < slide && s.progressDotDone]} />
          ))}
        </View>
        <PressableScale onPress={() => shareText('Check this out on Instilify')} style={s.closeBtn} accessibilityLabel="Share your year">
          <Ionicons name="share-outline" size={18} color="#fff" />
        </PressableScale>
      </View>

      <View style={s.slideContent}>
        <Ionicons name={current.icon} size={44} color="#fff" style={s.slideIcon} />
        <Text style={s.slideSubtitle}>{current.subtitle}</Text>
        <Text style={s.slideTitle}>{current.title}</Text>
        <Text style={s.slideText}>{current.content}</Text>

        {!!current.detail && (
          <View style={s.detailCard}>
            <Text style={s.detailLabel}>{current.detail.label}</Text>
            <Text style={s.detailValue}>{current.detail.value}</Text>
            <Text style={s.detailSub}>{current.detail.sub}</Text>
          </View>
        )}
      </View>

      <View style={s.navRow}>
        <PressableScale onPress={() => setSlide(Math.max(0, slide - 1))} style={[s.navBtn, slide === 0 && { opacity: 0.3 }]} disabled={slide === 0} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </PressableScale>
        <Text style={s.slideCounter}>{slide + 1} / {slides.length}</Text>
        <PressableScale onPress={() => setSlide(Math.min(slides.length - 1, slide + 1))} style={[s.navBtn, slide === slides.length - 1 && { opacity: 0.3 }]} disabled={slide === slides.length - 1} accessibilityLabel="Next slide">
          <Ionicons name="chevron-forward" size={24} color="#fff" />
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  closeBtn: { width: 44, height: 44, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  progressBar: { flexDirection: 'row', gap: 3, flex: 1, marginHorizontal: spacing.md },
  progressDot: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.15)' },
  progressDotActive: { backgroundColor: '#fff' },
  progressDotDone: { backgroundColor: 'rgba(255,255,255,0.5)' },
  slideContent: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.xl * 2 },
  slideIcon: { marginBottom: spacing.lg },
  stateWrap: { flex: 1, backgroundColor: palette.bg },
  stateBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl },
  stateTitle: { color: palette.text, fontSize: 17, fontWeight: '700' },
  stateText: { color: palette.textDim, fontSize: 14, textAlign: 'center', lineHeight: 20 },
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

export default function CreatorWrappedScreen() {
  return <CreatorWrappedScreenContent />;
}
