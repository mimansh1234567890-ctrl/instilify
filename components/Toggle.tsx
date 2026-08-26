import { Platform, Switch } from 'react-native';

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
}: {
  value: boolean;
  onValueChange?: (next: boolean) => void;
  disabled?: boolean;
}) {
  const web =
    Platform.OS === 'web'
      ? ({ activeThumbColor: palette.primary, activeTrackColor: alpha(palette.primary, 0.4) } as object)
      : null;

  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      trackColor={{ false: palette.surfaceHigh, true: alpha(palette.primary, 0.4) }}
      thumbColor={value ? palette.primary : palette.textDim}
      ios_backgroundColor={palette.surfaceHigh}
      {...web}
    />
  );
}
