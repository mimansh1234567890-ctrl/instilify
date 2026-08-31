import { Platform, Pressable, StyleSheet, Switch, View } from 'react-native';

import { alpha, palette } from '@/constants/theme';

/**
 * A switch that is the brand's colour on every platform this ships to.
 *
 * React Native Web ignores `thumbColor` when the switch is on. Its Switch
 * reads `value ? (activeThumbColor ?? defaultActiveThumbColor) : (thumbColor
 * ?? defaultThumbColor)` — so the orange `thumbColor` every call site was
 * carefully passing applied only to the OFF state, and every enabled toggle in
 * the app rendered in react-native-web's default teal. Confirmed in
 * node_modules/react-native-web/dist/exports/Switch/index.js, and on screen:
 * Dark Mode in Settings showed an orange track with a teal thumb.
 *
 * Teal is not a brand colour here. Where it does appear, mint means money you
 * can spend — so a toggle wearing it is both off-palette and borrowing a
 * meaning it does not have.
 *
 * The active colours are web-only props, so they are spread only there rather
 * than handed to a native component that has no use for them.
 *
 * The five call sites also disagreed with each other: track alphas of 0.4,
 * 0.5, 0.6 and solid, thumbs of primary, textGhost, '#fff' and '#f4f4f5'. Four
 * treatments for one control. A wrapper means the next one cannot get it
 * wrong, and this one is settled in a single place.
 */
export function Toggle({
  value,
  onValueChange,
  disabled,
  label,
}: {
  value: boolean;
  onValueChange?: (next: boolean) => void;
  disabled?: boolean;
  /**
   * What this switch turns on, said out loud.
   *
   * Every call site puts the words in a sibling `<Text>` — "Face ID", "Dark
   * mode", "Show my rate card". A sighted person reads the row; a screen
   * reader reached the switch itself and announced "switch, off" with nothing
   * to say what would change. Measured on /settings: two switches, neither
   * with a name.
   *
   * Optional in the type only because the switch still works without it. It is
   * not optional in practice, and `Toggle.test.tsx` asserts every call site
   * passes one.
   */
  label?: string;
}) {
  const web =
    Platform.OS === 'web'
      ? ({ activeThumbColor: palette.primary, activeTrackColor: alpha(palette.primary, 0.4) } as object)
      : null;

  /**
   * The switch itself renders 40x20, which is under the 24px minimum WCAG
   * 2.5.8 asks of a target. Every call site puts it at the end of a row whose
   * label is not itself pressable, so the switch is the whole target — seven
   * of them across settings, privacy and profile were the largest group of
   * genuine target-size failures in the app.
   *
   * A 44x44 wrapper rather than a bigger switch: the control keeps the size it
   * is drawn at, and the area a finger has to find grows around it.
   *
   * The wrapper has to be pressable for that to be true. A plain View around
   * the switch changes nothing — the target is whatever actually toggles, and
   * the audit measured the switch itself at 40x20 with the View in place. It
   * is deliberately not focusable and not an accessibility node: the switch
   * inside already is both, and a second stop on the same control would be
   * one Tab press for nothing.
   */
  return (
    <Pressable
      style={s.target}
      focusable={false}
      accessible={false}
      disabled={disabled}
      /* react-native-web gives a Pressable tabIndex 0 whenever it has an
         onPress, and ignores `focusable={false}` while doing it — measured as
         seven unnamed 44x44 tab stops on /settings, /privacy-settings and
         /profile, one beside each switch. The attribute has to be set
         directly. Not aria-hidden: that would take the switch inside out of
         the accessibility tree with it. */
      {...(Platform.OS === 'web' ? ({ tabIndex: -1 } as object) : null)}
      onPress={() => onValueChange?.(!value)}>
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      accessibilityLabel={label}
      trackColor={{ false: palette.surfaceHigh, true: alpha(palette.primary, 0.4) }}
      thumbColor={value ? palette.primary : palette.textDim}
      ios_backgroundColor={palette.surfaceHigh}
      {...web}
    />
    </Pressable>
  );
}

const s = StyleSheet.create({
  target: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
