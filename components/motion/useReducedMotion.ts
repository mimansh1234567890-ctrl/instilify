import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Whether this person has asked the system to reduce motion.
 *
 * ── Why every primitive here reads this ────────────────────────────────
 *
 * For some people animation is not decoration — it is nausea, or a migraine, or
 * an attention cost they cannot spare. iOS and Android both expose the setting;
 * ignoring it means the product is unusable for them in a way they have already
 * told the operating system about.
 *
 * The answer is never "no animation". State still has to change visibly, or the
 * screen appears to jump. So the primitives keep the opacity and drop the
 * travel: things still arrive, they just do not fly.
 *
 * Defaults to false and corrects itself, because the first frame renders before
 * the query resolves — and defaulting to reduced would make every device fade
 * in flatly for one frame.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let alive = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive) setReduced(value);
      })
      .catch(() => {
        // A platform that cannot answer is not a reason to refuse animation to
        // everyone on it.
      });

    // The setting can change while the app is open, and a person who turns it
    // on mid-session means it now.
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      if (alive) setReduced(value);
    });

    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);

  return reduced;
}
