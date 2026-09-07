import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { Seal } from './Seal';
import { identity } from '@/constants/theme';
import { type } from '@/constants/type';
import { fromMinor, moneyShort } from '@/lib/money';

/**
 * The mark, watching over a screen, with one line saying what it is doing.
 *
 * ── Why a component and not a Seal at each call site ───────────────────
 *
 * The state is not a styling choice — it is derived from the money, every time,
 * the same way. A screen that decided for itself whether the eyes look down
 * would eventually get it wrong on one screen and nowhere else, which is worse
 * than not having it: a status light that is sometimes wrong is read as
 * decoration, and then it is not a status light.
 *
 * Drop it as the last child of a `flex: 1` parent. It positions itself and does
 * not take touches from what is underneath.
 *
 * ── Where it must not go ───────────────────────────────────────────────
 *
 * Not on sign-in, not on onboarding beyond the mark's own screens, and not on
 * anything that is not about money. Everywhere it appears it should be able to
 * answer "what is happening to my money right now" without the person reading a
 * word — and if a screen has no answer to that, it should not carry the mark.
 */
export function SealWatch({
  /** Paise held for this person. Zero means nothing is being held. */
  heldMinor,
  /** True once that money has actually left escrow. */
  released = false,
  /** Lifted on screens with a tab bar, so it does not sit on top of it. */
  aboveTabBar = false,
  style,
}: {
  heldMinor: number;
  released?: boolean;
  aboveTabBar?: boolean;
  style?: ViewStyle;
}) {
  const holding = !released && heldMinor > 0;

  const label = released
    ? 'Released'
    : holding
      ? `${moneyShort(fromMinor(heldMinor))} held for you`
      : 'Nothing held';

  return (
    <View
      pointerEvents="none"
      style={[s.wrap, { bottom: aboveTabBar ? 92 : 18 }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={s.label} numberOfLines={1}>
        {label}
      </Text>
      <Seal size={36} state={released ? 'broken' : holding ? 'holding' : 'watching'} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  label: {
    ...type.label,
    textTransform: 'uppercase',
    // Faint on purpose. It must never compete with the balance above it.
    color: identity.paper,
    opacity: 0.42,
    textAlign: 'right',
  },
});
