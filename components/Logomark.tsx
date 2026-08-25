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
      {/* Both blocks solid, including the monochrome mark.
          The lower one carried opacity 0.72 so it would read as distinct on a
          single-colour mark. Rendered at 44px on the login screen's orange
          fill, that produced a translucent brown that looked like neither the
          ink nor the fill — the mark read as one dark block with a smudge
          under it. The blocks are already separated by a 4-unit gap; the gap
          is what makes them two, and it survives at icon size where a
          20%-opacity difference does not. */}
      <View style={block(40, 52, monochrome ?? palette.brandStrong)} />
    </View>
  );
}
