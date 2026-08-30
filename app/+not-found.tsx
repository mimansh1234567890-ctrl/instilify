import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/motion';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { ScreenTitle } from '@/components/ScreenTitle';

export default function NotFoundScreen() {
  const router = useRouter();

  return (
    <View style={s.container}>
      <ScreenTitle hidden>Page not found</ScreenTitle>
      <View style={s.iconWrap}>
        <Ionicons name="compass-outline" size={34} color={palette.primary} />
      </View>
      <Text style={s.title}>Screen not found</Text>
      <Text style={s.sub}>That link doesn&apos;t point anywhere in Instilify.</Text>

      <PressableScale onPress={() => router.replace('/(tabs)')} style={{ marginTop: 26 }}>
        <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.btn}>
          <Ionicons name="home" size={18} color={palette.onPrimary} />
          <Text style={s.btnText}>Back to Home</Text>
        </LinearGradient>
      </PressableScale>
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 26,
    backgroundColor: alpha(palette.primary, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
  },
  title: { color: palette.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  sub: { color: palette.textFaint, fontSize: 14.5, marginTop: spacing.sm, textAlign: 'center', lineHeight: 21 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingVertical: 15,
    paddingHorizontal: 34,
  },
  btnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
});
