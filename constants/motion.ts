/**
 * How this product moves.
 *
 * ── Why tokens rather than numbers at each call site ───────────────────
 *
 * Sixteen of a hundred and seven screens animated, each with its own duration
 * picked by whoever wrote it. That reads as unfinished even when every screen is
 * individually fine, because inconsistent timing is what the eye notices first —
 * before colour, before layout. A product feels considered when everything
 * decelerates the same way.
 *
 * The durations are short on purpose. Motion that announces itself is motion
 * the user waits through; the job here is to explain where something came from,
 * not to perform.
 */
export const duration = {
  /** Press feedback. Must feel instant — anything slower reads as lag. */
  instant: 90,
  /** The default: entrances, fades, colour changes. */
  base: 220,
  /** Larger surfaces — sheets, modals — which need longer to read as one move. */
  slow: 320,
} as const;

/**
 * Decelerate on entry, accelerate on exit.
 *
 * Things arriving should settle; things leaving should get out of the way. The
 * asymmetry is what makes a transition feel physical rather than mechanical.
 */
/**
 * Bezier control points, not Easing objects.
 *
 * Kept as plain data so this file has no native dependency: tokens are the one
 * thing every screen imports, and a token module that pulls in Reanimated cannot
 * be read by anything that is not a running app — including a test. The
 * primitives build the curve; this decides its shape.
 */
export const curve = {
  /** Entering the screen. */
  enter: [0.16, 1, 0.3, 1],
  /** Leaving it. */
  exit: [0.7, 0, 0.84, 0],
  /** Continuous or reversible changes, where neither end is an arrival. */
  inOut: [0.65, 0, 0.35, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

/**
 * Springs for anything the finger is touching.
 *
 * A press should track the finger, so it is a spring rather than a duration —
 * the interruption behaviour is the whole point. Damping is high enough that
 * nothing visibly oscillates: bounce on a button reads as a toy.
 */
export const spring = {
  press: { damping: 18, stiffness: 320, mass: 0.6 },
  /** Sheets and cards, which are heavier and may travel further. */
  surface: { damping: 22, stiffness: 180, mass: 0.9 },
} as const;

/** How far an entering element travels. Enough to have a direction, not a journey. */
export const travel = {
  sm: 8,
  md: 16,
} as const;

/**
 * The delay between siblings in a list.
 *
 * Capped deliberately: a stagger over twenty rows becomes a queue the user
 * watches. Past `staggerMax` items everything arrives together, which is the
 * honest answer for a long list.
 */
export const stagger = {
  step: 45,
  max: 6,
} as const;

/** The scale a pressable settles at while held. */
export const pressScale = 0.97;
