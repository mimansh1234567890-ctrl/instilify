import { useEffect } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { identity } from '@/constants/theme';
import { mark } from '@/constants/motion';
import { useReducedMotion } from './motion/useReducedMotion';

/**
 * The mark, watching.
 *
 * ── What this is ───────────────────────────────────────────────────────
 *
 * The seal from `web/src/app/icon.svg`: a red disc ringed by sixteen dots with
 * an inner ring. Those dots are a *serration* — the milled edge of a struck
 * coin — and the inner ring reads as an eye. Given a pulse it becomes the only
 * character this product needs, and it is the product's own mark rather than a
 * mascot bolted onto it.
 *
 * ── Why it earns its place ─────────────────────────────────────────────
 *
 * It is a status light, not decoration. Instilify's whole promise is that it
 * holds money in the middle of a deal, so the mark sits wherever money is and
 * shows what it is doing: eyes level when nothing is held, eyes **down on the
 * money** when something is, and split in two once it has been released. A
 * brand or a creator can read the state of their money without reading a word.
 *
 * It never appears on a screen where somebody is counting money and nothing has
 * happened yet. A character next to a person checking whether their money is
 * safe reads as a company not taking it seriously.
 *
 * ── Why Views and not an SVG ───────────────────────────────────────────
 *
 * `react-native-svg` is not a dependency. Sixteen dots is a lot of boxes, but
 * each is a circle on a rotated axis, which Views do exactly as well — and the
 * animation is Reanimated either way.
 *
 * ── This is now the only mark ──────────────────────────────────────────
 *
 * `Logomark` used to draw a second one — two uprights with a form suspended
 * between them — and login and register wore it inside a brand-gradient tile.
 * It has been deleted. A company with two marks has none, and of the two this
 * is the one the rest of the product is already built out of: the seal red in
 * `identity.seal` is lifted from this file's own icon, and the whole
 * paper-and-seal language descends from what a seal MEANS. See
 * docs/DESIGN_SYSTEM.md for the full reasoning.
 */
export function Seal({
  size = 38,
  state = 'watching',
  style,
}: {
  size?: number;
  /** What the money on this screen is doing. */
  state?: 'watching' | 'holding' | 'broken';
  style?: ViewStyle;
}) {
  const reduced = useReducedMotion();

  const breath = useSharedValue(0);
  const turn = useSharedValue(0);
  const lid = useSharedValue(0);
  const drift = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      // Not "no animation" — no *motion*. The mark still renders at rest, which
      // is the readable state; it simply stops moving.
      cancelAnimation(breath);
      cancelAnimation(turn);
      cancelAnimation(lid);
      cancelAnimation(drift);
      breath.value = 0;
      turn.value = 0;
      lid.value = 0;
      drift.value = 0;
      return;
    }

    breath.value = withRepeat(
      withTiming(1, { duration: mark.breathe / 2, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
    turn.value = withRepeat(withTiming(1, { duration: mark.serration, easing: Easing.linear }), -1);
    drift.value = withRepeat(
      withTiming(1, { duration: mark.glance / 2, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
    // Twice, then rest — a single blink reads as a glitch, three as a tic.
    const shut = Math.round(mark.blink * 0.03);
    lid.value = withRepeat(
      withSequence(
        withTiming(0, { duration: Math.round(mark.blink * 0.41) }),
        withTiming(1, { duration: shut }),
        withTiming(0, { duration: shut }),
        withTiming(1, { duration: shut }),
        withTiming(0, { duration: Math.round(mark.blink * 0.44) }),
      ),
      -1,
    );

    return () => {
      cancelAnimation(breath);
      cancelAnimation(turn);
      cancelAnimation(lid);
      cancelAnimation(drift);
    };
  }, [reduced, breath, turn, lid, drift]);

  const breathing = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + breath.value * 0.05 }],
  }));
  const serration = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value * 360}deg` }],
  }));
  const lidStyle = useAnimatedStyle(() => ({ opacity: lid.value }));
  const pupilStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (drift.value - 0.5) * (size * 0.08) }],
  }));

  // Geometry lifted from the icon's 40-unit viewBox so the two cannot drift.
  const disc = size * (17.4 / 20);
  const dot = size * (2.6 / 20);
  const ringRadius = size * (18.6 / 40);
  const inner = size * (13.6 / 20);
  const eye = size * (4.6 / 20);
  const pupil = size * (1.6 / 20);

  const broken = state === 'broken';
  const eyesDown = state === 'holding';

  return (
    <Animated.View
      style={[{ width: size, height: size }, breathing, style]}
      accessibilityRole="image"
      accessibilityLabel={
        broken ? 'Released' : eyesDown ? 'Money held in escrow' : 'Nothing held'
      }
    >
      {/* The serration, turning. */}
      <Animated.View style={[StyleSheet.absoluteFill, serration]}>
        {SPOKES.map((angle) => (
          <View
            key={angle}
            style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${angle}deg` }] }]}
          >
            <View
              style={{
                position: 'absolute',
                left: size / 2 - dot / 2,
                top: size / 2 - ringRadius - dot / 2,
                width: dot,
                height: dot,
                borderRadius: dot / 2,
                backgroundColor: identity.seal,
              }}
            />
          </View>
        ))}
      </Animated.View>

      {/* The disc — whole, or in two halves once the money has gone. */}
      {broken ? (
        <>
          <View style={[half(size, disc), { left: size / 2 - disc / 2 - disc * 0.09, backgroundColor: identity.seal, borderTopRightRadius: 0, borderBottomRightRadius: 0 }]} />
          <View style={[half(size, disc), { left: size / 2 + disc * 0.09 - disc / 2, backgroundColor: identity.sealDeep, borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }]} />
        </>
      ) : (
        <View
          style={{
            position: 'absolute',
            left: size / 2 - disc / 2,
            top: size / 2 - disc / 2,
            width: disc,
            height: disc,
            borderRadius: disc / 2,
            backgroundColor: identity.seal,
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: disc / 2 - inner / 2,
              top: disc / 2 - inner / 2,
              width: inner,
              height: inner,
              borderRadius: inner / 2,
              borderWidth: Math.max(1, size * 0.035),
              borderColor: identity.paper,
              opacity: 0.5,
            }}
          />
          {/* The eye drops onto the money when there is money to watch. */}
          <View
            style={{
              position: 'absolute',
              left: disc / 2 - eye / 2,
              top: disc / 2 - eye / 2 + (eyesDown ? size * 0.04 : 0),
              width: eye,
              height: eye,
              borderRadius: eye / 2,
              backgroundColor: identity.ink,
              opacity: 0.9,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Animated.View
              style={[
                {
                  width: pupil,
                  height: pupil,
                  borderRadius: pupil / 2,
                  backgroundColor: identity.paper,
                  opacity: 0.9,
                  transform: [{ translateY: eyesDown ? pupil * 0.4 : -pupil * 0.5 }],
                },
                pupilStyle,
              ]}
            />
          </View>
          {/* The lid, which is simply the disc drawn over the eye. */}
          <Animated.View
            style={[
              {
                position: 'absolute',
                left: 0,
                top: 0,
                width: disc,
                height: disc / 2,
                backgroundColor: identity.seal,
                borderTopLeftRadius: disc / 2,
                borderTopRightRadius: disc / 2,
              },
              lidStyle,
            ]}
          />
        </View>
      )}
    </Animated.View>
  );
}

/** Sixteen spokes, 22.5 degrees apart, as the icon has them. */
const SPOKES = Array.from({ length: 16 }, (_, i) => i * 22.5);

function half(size: number, disc: number): ViewStyle {
  return {
    position: 'absolute',
    top: size / 2 - disc / 2,
    width: disc / 2,
    height: disc,
    borderRadius: disc / 2,
  };
}
