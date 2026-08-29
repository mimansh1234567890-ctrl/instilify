import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

/* Imported from the module rather than the barrel: the barrel also pulls the
   Appear animation and its easing table, and this bar needs neither. */
import { PressableScale } from '@/components/motion/PressableScale';
import { palette, radius, spacing } from '@/constants/theme';
import { type as typeScale } from '@/constants/type';

/**
 * The bar every screen was writing for itself.
 *
 * Eighty-nine of the app's 109 screens declared their own `headerTitle` style,
 * and between them they used five sizes for the same thing: 20 in fifty-seven
 * screens, 17 in eighteen, 18 in eight, 16 in five, 24 in one. The scale in
 * constants/type.ts says a screen title is `h1`, and until now nothing in the
 * app imported that file at all — a considered six-size scale, built with a
 * test, adopted nowhere.
 *
 * Two things come free from putting the bar in one place.
 *
 * A heading. Measured across sixteen screens: three headings in total, so a
 * screen reader had almost nothing to navigate by. `role="heading"` with a
 * level makes the title of a screen findable, which is the first thing
 * somebody using one looks for.
 *
 * And a hit target. The back control was 36x36 nearly everywhere, under the
 * 44pt minimum, and react-native-web does not implement `hitSlop` on Pressable
 * so nothing was softening that on the web.
 */
export function ScreenHeader({
  title,
  onBack,
  right,
  subtitle,
}: {
  title: string;
  /** Defaults to going back. Pass a function to do something else, or null for no control. */
  onBack?: (() => void) | null;
  /** The action on the right, if the screen has one. */
  right?: ReactNode;
  subtitle?: string;
}) {
  const router = useRouter();
  const back = onBack === null ? null : onBack ?? (() => router.back());

  return (
    <View style={s.header}>
      {back ? (
        <PressableScale
          onPress={back}
          style={s.control}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
      ) : (
        <View style={s.control} />
      )}

      <View style={s.titleWrap}>
        <Text
          style={s.title}
          numberOfLines={1}
          accessibilityRole="header"
          {...(Platform.OS === 'web' ? { role: 'heading', 'aria-level': 1 } : null)}>
          {title}
        </Text>
        {!!subtitle && (
          <Text style={s.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>

      {/* Balances the back control so the title stays centred with or without
          an action on the right. */}
      <View style={s.control}>{right}</View>
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  control: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: { flex: 1, alignItems: 'center' },
  title: { ...typeScale.h1, color: palette.text, textAlign: 'center' },
  subtitle: { ...typeScale.caption, color: palette.textDim, textAlign: 'center' },
});
