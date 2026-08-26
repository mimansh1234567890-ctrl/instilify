import { View, type ViewStyle } from 'react-native';

import { palette } from '@/constants/theme';

/**
 * The Instilify mark: something held between two parties.
 *
 * ── The shape ──────────────────────────────────────────────────────────
 *
 * Two uprights of unequal height with one form suspended between them. That
 * is the product: a brand's money sits in escrow, held, until the work lands.
 *
 * The uprights are deliberately NOT the same height. An earlier draft made
 * them equal and the mark read as a capital H — which is a poor letter to
 * carry for a company called Instilify. Dropping and shortening the right
 * upright breaks the letter reading while keeping the silhouette.
 *
 * The gaps either side of the held form are 4 units, not 2. On the two-tone
 * mark colour does the separating, but the monochrome mark has only the gap:
 * rendered as ink on the brand fill at 16 and 24px, a 2-unit gap is under a
 * pixel and the three shapes fused into one clump. 4 units survives to 16px.
 * Measured, not guessed — if you change the geometry, re-render it small
 * before believing it.
 *
 * ── Why Views and not an SVG ───────────────────────────────────────────
 *
 * Three rounded rectangles. `react-native-svg` is not a dependency here and
 * adding one to draw three boxes would be a poor trade — this renders
 * identically and costs nothing.
 *
 * ── The assets ─────────────────────────────────────────────────────────
 *
 * assets/images/*.png are generated from this same geometry rather than
 * drawn by hand, so the component and the app icon cannot drift apart.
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
  /** A rounded rect placed on the mark's 100-unit square. */
  const part = (
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: string,
  ): ViewStyle => ({
    position: 'absolute',
    left: x * u,
    top: y * u,
    width: w * u,
    height: h * u,
    borderRadius: r * u,
    backgroundColor: color,
  });

  const post = monochrome ?? palette.brand;
  const held = monochrome ?? palette.brandStrong;

  return (
    <View
      style={[{ width: size, height: size }, style]}
      accessibilityRole="image"
      accessibilityLabel="Instilify"
    >
      <View style={part(14, 6, 18, 88, 9, post)} />
      <View style={part(68, 26, 18, 68, 9, post)} />
      <View style={part(36, 24, 28, 32, 12, held)} />
    </View>
  );
}
