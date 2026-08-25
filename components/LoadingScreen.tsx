import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef } from 'react';

import { useReducedMotion } from '@/components/motion';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';

/**
 * Premium animated loading screen shown during auth state resolution.
 * Logo pulses + ring rotates + dots animate.
 */
export function LoadingScreen() {
  const logoScale = useRef(new Animated.Value(0.7)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const ringRotate = useRef(new Animated.Value(0)).current;
  const dot1 = useRef(new Animated.Value(0.3)).current;
  const dot2 = useRef(new Animated.Value(0.3)).current;
  const dot3 = useRef(new Animated.Value(0.3)).current;

  const reduced = useReducedMotion();

  useEffect(() => {
    // Logo entrance
    Animated.parallel([
      Animated.spring(logoScale, { toValue: 1, tension: 40, friction: 7, useNativeDriver: true }),
      Animated.timing(logoOpacity, { toValue: 1, duration: 600, useNativeDriver: true }),
    ]).start();

    // Ring rotation. Held so it can be stopped; a spinning ring is exactly the
    // kind of continuous movement reduce-motion is asking to stop.
    const ring = Animated.loop(
      Animated.timing(ringRotate, {
        toValue: 1,
        duration: 3000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    if (!reduced) ring.start();

    // Dots pulse
    const pulseDot = (dot: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(dot, { toValue: 1, duration: 400, useNativeDriver: true }),
          Animated.timing(dot, { toValue: 0.3, duration: 400, useNativeDriver: true }),
        ])
      );

    const loops = [pulseDot(dot1, 0), pulseDot(dot2, 200), pulseDot(dot3, 400)];
    if (!reduced) loops.forEach((l) => l.start());

    /**
     * Four infinite loops, and nothing was stopping them.
     *
     * This is the startup screen: it mounts on launch and unmounts the moment
     * the app is ready, so every cold start orphaned a ring rotation and three
     * dot pulses. They are cheap individually and they never stop.
     */
    return () => {
      ring.stop();
      loops.forEach((l) => l.stop());
    };
  }, [reduced]);

  const spin = ringRotate.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <View style={s.container}>
      <View style={s.orbTop} />
      <View style={s.orbBottom} />

      <View style={s.center}>
        {/* Rotating ring */}
        <Animated.View style={[s.ring, { transform: [{ rotate: spin }] }]}>
          <View style={s.ringDot} />
        </Animated.View>

        {/* Logo */}
        <Animated.View style={[s.logoWrap, { opacity: logoOpacity, transform: [{ scale: logoScale }] }]}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.logoGrad}>
            <Ionicons name="sparkles" size={32} color={palette.onPrimary} />
          </LinearGradient>
        </Animated.View>
      </View>

      <Animated.View style={{ opacity: logoOpacity }}>
        <Text style={s.title}>Instilify</Text>
        <View style={s.dotsRow}>
          <Animated.View style={[s.dot, { opacity: dot1 }]} />
          <Animated.View style={[s.dot, { opacity: dot2 }]} />
          <Animated.View style={[s.dot, { opacity: dot3 }]} />
        </View>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbTop: {
    position: 'absolute',
    top: -100,
    left: -80,
    width: 350,
    height: 350,
    borderRadius: 175,
    backgroundColor: alpha(palette.primary, 0.05),
  },
  orbBottom: {
    position: 'absolute',
    bottom: -80,
    right: -100,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: alpha(palette.mint, 0.04),
  },
  center: {
    width: 100,
    height: 100,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xxl,
  },
  ring: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 2,
    borderColor: alpha(palette.primary, 0.15),
    borderTopColor: palette.primary,
  },
  ringDot: {
    position: 'absolute',
    top: -3,
    left: '50%',
    marginLeft: -3,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.primary,
  },
  logoWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoGrad: {
    width: 72,
    height: 72,
    borderRadius: radius.xxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: palette.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.lg,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: palette.primary,
  },
});
