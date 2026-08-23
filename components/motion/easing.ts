import { Easing } from 'react-native-reanimated';

import { curve } from '@/constants/motion';

/**
 * The curves, built once.
 *
 * `Easing.bezier` allocates, so calling it inside a worklet on every frame is
 * work for nothing. This is also the only place Reanimated meets the tokens,
 * which keeps `constants/motion.ts` importable anywhere.
 */
export const easing = {
  enter: Easing.bezier(...curve.enter),
  exit: Easing.bezier(...curve.exit),
  inOut: Easing.bezier(...curve.inOut),
} as const;
