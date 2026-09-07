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

/**
 * The four movements the paper-and-seal system is built from.
 *
 * They sit alongside `duration` rather than inside it because each names a
 * specific thing happening, not a speed: a seal landing is not "slow", it is a
 * seal landing, and it is 620ms because that is how long a hand takes.
 *
 * `grow` scales from the BASELINE and `fill` from its START edge — a bar grows
 * from the axis, a meter fills from where it is measured. Getting either origin
 * wrong turns a measurement into a slide, which is the same mistake twice.
 */
export const movement = {
  /** The seal landing: 1.34x and rotated, settling to rest with a squash. */
  press: 620,
  /** A row or a sheet arriving, travelling `travel.sm`. */
  rise: 420,
  /** A bar, scaleY from the baseline. */
  grow: 520,
  /** A meter, scaleX from its start edge. */
  fill: 520,
  /** A sheet turning over to its other face. */
  turn: 320,
} as const;

/**
 * How the mark behaves when it is watching over a screen.
 *
 * Deliberately slow. A mark that competes with a number on a money screen has
 * failed at its job; these are long enough that a person notices only if they
 * stop and look.
 */
export const mark = {
  /** Scale 1 to 1.05 and back. */
  breathe: 4200,
  /** Twice, then rest. */
  blink: 6400,
  /** One turn of the serration. */
  serration: 34000,
  /** The pupil drifting, never leaving the eye. */
  glance: 11000,
} as const;

/** The scale a pressable settles at while held. */
export const pressScale = 0.97;
