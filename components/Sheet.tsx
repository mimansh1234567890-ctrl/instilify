import { type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { identity, onPaper } from '@/constants/theme';

/**
 * A record, rendered as paper.
 *
 * ── The rule this exists to enforce ────────────────────────────────────
 *
 * **Anything that is a record renders on PAPER; navigation and chrome are
 * INK.** A receipt, a statement, a brief, a contract, a tax certificate, a
 * settled score — those are things that happened, and they are printed. A tab
 * bar, a feed, a composer, an upload well are not records and stay on ink.
 *
 * The rule only works if a surface is one or the other. Half-lit cards between
 * the two are what made the first drafts of this design read as generic: once
 * every block is a slightly different grey, "this is a record" stops being
 * something the eye can see and becomes something you have to read.
 *
 * ── Why a component and not a style ────────────────────────────────────
 *
 * Paper has weight, and weight is three things that must agree: a second ply
 * showing at the bottom edge, a shadow onto the ink beneath, and a lift when
 * this is the sheet being read. Written per screen they drift within a week —
 * one sheet with a ply and no shadow reads as a rendering bug rather than a
 * choice.
 *
 * ── Note on the ply ────────────────────────────────────────────────────
 *
 * It sits *behind* and *below*, offset by 5px, and it is a real View rather
 * than a second border because a border cannot be offset. It is what makes a
 * sheet look like the top of a stack rather than a rectangle, and it is the
 * cheapest depth in the whole system.
 */
export function Sheet({
  children,
  /** The sheet being read lifts off the ink. Use for the focused record only. */
  lifted = false,
  /** Drop the ply where sheets are stacked in a list and would collide. */
  flat = false,
  style,
}: {
  children: ReactNode;
  lifted?: boolean;
  flat?: boolean;
  style?: ViewStyle;
}) {
  return (
    <View style={[s.wrap, lifted && s.lift]}>
      {!flat && <View style={s.ply} pointerEvents="none" />}
      <View style={[s.paper, style]}>{children}</View>
    </View>
  );
}

/**
 * A hairline across a sheet.
 *
 * Rules, not borders: they run the full width of the paper rather than boxing
 * a thing in. `strong` separates sections, the default separates rows — and
 * nothing in this system uses both on the same edge.
 */
export function Rule({ strong = false, style }: { strong?: boolean; style?: ViewStyle }) {
  return (
    <View
      style={[
        { height: StyleSheet.hairlineWidth * 2, backgroundColor: strong ? onPaper.rule : onPaper.hairline },
        style,
      ]}
    />
  );
}

const s = StyleSheet.create({
  wrap: {
    position: 'relative',
  },
  paper: {
    backgroundColor: identity.paper,
    // Square, or very nearly. Radius above 4 belongs to the seal and to pills;
    // a record with rounded corners is a card again.
    borderRadius: 2,
  },
  ply: {
    position: 'absolute',
    left: 5,
    right: 5,
    bottom: -5,
    height: 5,
    backgroundColor: identity.paperPly,
    borderRadius: 2,
  },
  lift: {
    transform: [{ translateY: -3 }],
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
});
