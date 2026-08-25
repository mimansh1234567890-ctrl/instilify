import { View, type ViewStyle } from 'react-native';

import { palette } from '@/constants/theme';

/**
 * The Instilify mark: an I stepped and broken.
 *
 * ── Why two Views and not an SVG ───────────────────────────────────────
 *
 * The mark is two rounded rectangles. `react-native-svg` is not a dependency
 * here and adding one to draw two boxes would be a poor trade — this renders
 * identically and costs nothing.
 *
 * The geometry is the artboard's, on a 100-unit square: the orange block at
 * (26,4) 34×44 with a 10 radius, the red at (40,52). They overlap horizontally
 * on purpose. An earlier draft offset them by a full block width and at icon
 * size they read as two unrelated objects rather than one form with a break in
 * it — the break is the point, the moment a brand approves and money moves.
 *
 * One component rather than a copy per screen: login and register each drew
 * their own sparkle before this, which is how a product ends up with two logos.
 */
export function Logomark({
  size = 40,
  style,
  /** For a mark sitting on the brand fill, where the two-tone version vanishes. */
  monochrome,
}: {
  size?: number;
  style?: ViewStyle;
  monochrome?: string;
}) {
  const u = size / 100;
  const block = (x: number, y: number, color: string): ViewStyle => ({
    position: 'absolute',
    left: x * u,
    top: y * u,
    width: 34 * u,
    height: 44 * u,
    borderRadius: 10 * u,
    backgroundColor: color,
  });

  return (
    <View
      style={[{ width: size, height: size }, style]}
      accessibilityRole="image"
      accessibilityLabel="Instilify"
    >
      <View style={block(26, 4, monochrome ?? palette.brand)} />
      <View
        style={[
          block(40, 52, monochrome ?? palette.brandStrong),
          // On a single-colour mark the lower block needs to stay distinct
          // from the upper one, which the two-tone version gets from hue.
          monochrome ? { opacity: 0.72 } : null,
        ]}
      />
    </View>
  );
}
