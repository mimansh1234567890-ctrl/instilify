/**
 * The motion layer.
 *
 * Imported from one place so a screen adopting it does not have to know which
 * file each primitive lives in — and so the set stays small enough to hold in
 * mind. If this grows past a handful of exports, that is a sign the system is
 * accumulating special cases rather than being used.
 */
export { Appear } from './Appear';
export { PressableScale } from './PressableScale';
export {
  Skeleton, SkeletonCard, SkeletonList, SkeletonMetric, SkeletonRow, SkeletonText,
} from './Skeleton';
export { useReducedMotion } from './useReducedMotion';
