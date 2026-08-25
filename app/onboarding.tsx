import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Dimensions, FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';

import { alpha, gradients, palette, type Gradient , spacing} from '@/constants/theme';
import { useAuth } from '@/lib/auth';

const { width, height } = Dimensions.get('window');

type Slide = {
  icon: keyof typeof Ionicons.glyphMap;
  gradient: Gradient;
  title: string;
  desc: string;
  accent: string;
};

const slides: Slide[] = [
  {
    icon: 'sparkles',
    gradient: gradients.primary,
    title: 'AI-Powered\nCreator Discovery',
    desc: 'Find the perfect creators for your brand using our intelligent matching engine. No more endless scrolling.',
    accent: palette.primary,
  },
  {
    icon: 'shield-checkmark',
    gradient: gradients.mint,
    title: 'Secure Escrow\nPayments',
    desc: 'Smart contracts protect both creators and brands. Funds release automatically on milestone completion.',
    accent: palette.mint,
  },
  {
    icon: 'bar-chart',
    gradient: gradients.blush,
    title: 'Real-Time\nCampaign Analytics',
    desc: 'Track ROI, engagement, and creator performance with beautiful dashboards updated in real-time.',
    accent: palette.pink,
  },
  {
    icon: 'chatbubbles',
    gradient: gradients.gold,
    title: 'Seamless\nCollaboration',
    desc: 'Built-in chat, contract management, and content approval — everything in one place.',
    accent: palette.amber,
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { completeOnboarding } = useAuth();
  const flatRef = useRef<FlatList<Slide>>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  // Marking onboarding as seen is what lets the root guard stop redirecting
  // back here; skipping it would bounce the user into an onboarding loop.
  const finish = useCallback(async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await completeOnboarding();
    showToast('success', 'Welcome to Instilify! 🌟', 'Let\'s get you set up');
    router.replace('/login');
  }, [completeOnboarding, router]);

  const next = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (activeIdx < slides.length - 1) {
      const target = activeIdx + 1;
      flatRef.current?.scrollToIndex({ index: target, animated: true });
      setActiveIdx(target);
    } else {
      finish();
    }
  }, [activeIdx, finish]);

  return (
    <View style={s.container}>
      <PressableScale style={[s.skipBtn, { top: insets.top + 8 }]} onPress={finish}>
        <Text style={s.skipText}>Skip</Text>
      </PressableScale>

      <FlatList
        ref={flatRef}
        data={slides}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(_, i) => String(i)}
        // Every slide is exactly one screen wide; giving FlatList the layout up
        // front keeps scrollToIndex from throwing on not-yet-measured items.
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
        onScrollToIndexFailed={({ index }) => {
          flatRef.current?.scrollToOffset({ offset: index * width, animated: true });
        }}
        onMomentumScrollEnd={(e) => {
          const idx = Math.round(e.nativeEvent.contentOffset.x / width);
          setActiveIdx(Math.min(Math.max(idx, 0), slides.length - 1));
        }}
        renderItem={({ item }) => (
          <View style={[s.slide, { paddingTop: height * 0.12 + insets.top }]}>
            <View style={s.iconSection}>
              <View style={[s.iconGlow, { backgroundColor: alpha(item.accent, 0.05) }]} />
              <LinearGradient colors={item.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.iconCircle}>
                <Ionicons name={item.icon} size={48} color="#fff" />
              </LinearGradient>
            </View>

            <Text style={s.title}>{item.title}</Text>
            <Text style={s.desc}>{item.desc}</Text>
          </View>
        )}
      />

      <View style={[s.bottom, { paddingBottom: insets.bottom + 20 }]}>
        <View style={s.dots}>
          {slides.map((slide, i) => (
            <View key={i} style={[s.dot, activeIdx === i && { width: 28, backgroundColor: slide.accent }]} />
          ))}
        </View>

        <PressableScale onPress={next}>
          <LinearGradient
            colors={activeIdx === slides.length - 1 ? gradients.brand : gradients.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={s.nextBtn}>
            {activeIdx === slides.length - 1 ? (
              <Text style={s.nextText}>Get Started</Text>
            ) : (
              <Ionicons name="arrow-forward" size={22} color="#fff" />
            )}
          </LinearGradient>
        </PressableScale>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  skipBtn: { position: 'absolute', right: 24, zIndex: 10, paddingVertical: spacing.sm, paddingHorizontal: spacing.lg },
  skipText: { color: palette.textFaint, fontSize: 15, fontWeight: '600' },

  slide: { width, paddingHorizontal: 40, justifyContent: 'center', alignItems: 'center' },

  iconSection: { position: 'relative', alignItems: 'center', justifyContent: 'center', marginBottom: 48 },
  iconGlow: { position: 'absolute', width: 200, height: 200, borderRadius: 100 },
  iconCircle: { width: 110, height: 110, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },

  title: { color: palette.text, fontSize: 34, fontWeight: '800', textAlign: 'center', letterSpacing: -0.8, lineHeight: 42 },
  desc: { color: palette.textFaint, fontSize: 16, textAlign: 'center', lineHeight: 24, marginTop: spacing.lg, paddingHorizontal: 10 },

  bottom: {
    paddingHorizontal: spacing.xxl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#2a2a4a' },

  nextBtn: { borderRadius: 18, paddingHorizontal: 28, paddingVertical: spacing.lg, minWidth: 60, alignItems: 'center' },
  nextText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
