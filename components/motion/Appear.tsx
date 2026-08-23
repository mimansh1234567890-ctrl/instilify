import { type ReactNode, useEffect } from 'react';
import type { ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle, useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';

import { duration, stagger, travel } from '@/constants/motion';
import { easing } from './easing';
import { useReducedMotion } from './useReducedMotion';

/**
 * Something arriving on screen.
 *
 * ── Why a component rather than a hook at each call site ───────────────
 *
 * Entrances were written per screen, each with its own duration and distance,
 * which is why the app read as sixteen different products. The value of this is
 * not that it animates — it is that everything animates identically.
 *
 * `from` says where it came from, which should mean something: a row slides up
 * because the list grows downward, a sheet slides down because it descends. Used
 * without a reason it is just movement.
 */
export function Appear({
  children,
  from = 'below',
  distance = travel.md,
  delay = 0,
  /** Position in a list. Converts to a delay, capped so long lists do not queue. */
  index,
  style,
}: {
  children: ReactNode;
  from?: 'below' | 'above' | 'none';
  distance?: number;
  delay?: number;
  index?: number;
  style?: ViewStyle;
}) {
  const reduced = useReducedMotion();

  const progress = useSharedValue(0);

  const staggered =
    index === undefined ? delay : delay + Math.min(index, stagger.max) * stagger.step;

  useEffect(() => {
    progress.value = withDelay(
      // A stagger someone did not ask for is a queue they watch, so reduced
      // motion drops the delay as well as the travel.
      reduced ? 0 : staggered,
      withTiming(1, { duration: reduced ? duration.instant : duration.base, easing: easing.enter }),
    );
  }, [progress, reduced, staggered]);

  const animated = useAnimatedStyle(() => {
    const offset = from === 'above' ? -distance : distance;
    return {
      opacity: progress.value,
      // Opacity still changes under reduced motion — the state has to be
      // visible, or the screen appears to jump. Only the travel is dropped.
      transform: reduced || from === 'none' ? [] : [{ translateY: (1 - progress.value) * offset }],
    };
  });

  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
