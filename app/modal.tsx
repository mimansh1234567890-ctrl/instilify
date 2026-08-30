import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { ScreenTitle } from '@/components/ScreenTitle';

/**
 * Generic themed detail sheet.
 *
 * Replaces the Expo starter's light-mode "Modal / EditScreenInfo" placeholder,
 * which looked broken inside this dark app. Screens push here with
 * `{ title, message, icon, accent }` instead of leaving buttons inert.
 */
export default function ModalScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ title?: string; message?: string; icon?: string; accent?: string }>();

  const title = params.title ?? 'Instilify';
  const message = params.message ?? 'Nothing to show here yet.';
  const icon = (params.icon ?? 'information-circle') as keyof typeof Ionicons.glyphMap;
  const accent = params.accent ?? palette.primary;

  return (
    <View style={[s.container, { paddingBottom: insets.bottom + 24 }]}>
      <ScreenTitle hidden>Details</ScreenTitle>
      <View style={s.grabber} />

      <View style={[s.iconWrap, { backgroundColor: alpha(accent, 0.12) }]}>
        <Ionicons name={icon} size={30} color={accent} />
      </View>

      <Text style={s.title}>{title}</Text>
      <Text style={s.message}>{message}</Text>

      <PressableScale style={s.closeBtn} onPress={() => router.back()}>
        <Text style={s.closeText}>Got it</Text>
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
    paddingHorizontal: 32,
  },
  grabber: {
    position: 'absolute',
    top: 12,
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.textDisabled,
  },
  iconWrap: { width: 68, height: 68, borderRadius: radius.xxl, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xl },
  title: { color: palette.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.3, textAlign: 'center' },
  message: { color: palette.textFaint, fontSize: 14.5, lineHeight: 22, textAlign: 'center', marginTop: 10 },
  closeBtn: {
    marginTop: 28,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 40,
  },
  closeText: { color: palette.text, fontSize: 15, fontWeight: '700' },
});
