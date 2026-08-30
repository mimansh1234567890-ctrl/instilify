/**
 * The keyboard focus indicator must keep covering the shared primitives.
 *
 * There is no ring in any component's own styles — it comes from one CSS rule
 * in `app/+html.tsx`, which the web shell injects for the whole document. That
 * is the right place for it (it reaches every focusable element, including the
 * twelve bare Pressables and every input, which no component-level style
 * would), and it is also the easy thing to delete by accident.
 *
 * So this test asserts two halves that have to stay true together:
 *
 *   1. the rule exists, targets :focus-visible, has a real ring, and never
 *      removes one; and
 *   2. the primitives it relies on still render as elements a keyboard can
 *      reach, because a rule matching nothing is worth as much as no rule.
 *
 * Measured before this rule existed: all 828 focusable controls across 108
 * routes fell back to Chrome's `outline: auto 1px rgb(0, 95, 204)`, which is
 * 2.11–3.16:1 against this app's surfaces and worst on the primary button.
 */

jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (C: any) => C },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withSpring: (v: number) => v,
    withTiming: (v: number) => v,
    withDelay: (_d: number, v: number) => v,
  };
});
jest.mock('../motion/useReducedMotion', () => ({ useReducedMotion: () => false }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
}));
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));

import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { PressableScale } from '../motion/PressableScale';
import { ScreenHeader } from '../ScreenHeader';
import { Toggle } from '../Toggle';

const fs = jest.requireActual<{ readFileSync(p: string, e: string): string }>('fs');
const file = fs.readFileSync('app/+html.tsx', 'utf8');

/**
 * Only the CSS, never the prose around it.
 *
 * The first version of this test read the whole file and failed on its own
 * documentation, which explains *why* there is no `outline: none`. A guard
 * that trips on the comment describing it is a guard nobody keeps.
 */
const shell = (() => {
  const m = /const focusVisible = `([\s\S]*?)`;/.exec(file);
  if (!m) throw new Error('app/+html.tsx no longer declares a `focusVisible` stylesheet');
  return m[1];
})();

/** The tag that actually puts the stylesheet into the document. */
const injected = /__html:\s*focusVisible\s*\}/.test(file);

/** The colours the ring is allowed to be measured against, from the palette. */
const GROUNDS = ['#14100E', '#1C1714', '#221B17', '#2A211C'];

function luminance(hex: string): number {
  const c = hex.replace('#', '');
  const ch = [0, 2, 4]
    .map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
const ratio = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

describe('the global focus rule', () => {
  it('exists and is keyed on :focus-visible, not plain :focus', () => {
    expect(shell).toMatch(/:focus-visible\s*\{/);
  });

  it('is actually injected into the document, not merely declared', () => {
    // A stylesheet nobody renders is the same as no stylesheet.
    expect(injected).toBe(true);
  });

  it('draws a real ring rather than only changing a colour', () => {
    const rule = /:focus-visible\s*\{[^}]*outline:\s*(\d+)px\s+solid\s+(#[0-9A-Fa-f]{6})/.exec(shell);
    expect(rule).not.toBeNull();
    expect(Number(rule![1])).toBeGreaterThanOrEqual(2);
  });

  it('uses a ring colour that clears 3:1 on every ground the app paints', () => {
    const colour = /:focus-visible\s*\{[^}]*outline:\s*\d+px\s+solid\s+(#[0-9A-Fa-f]{6})/.exec(shell)![1];
    for (const ground of GROUNDS) {
      expect({ ground, ratio: Number(ratio(colour, ground).toFixed(2)), meets: ratio(colour, ground) >= 3 })
        .toMatchObject({ meets: true });
    }
  });

  it('places the ring outside the control, because no colour clears 3:1 on both the ground and the orange fill', () => {
    // #EDE7E3 on #F2762E is 2.31:1. Drawn outside, the ring sits on the dark
    // surface behind the button instead. The offset is load-bearing.
    expect(ratio('#EDE7E3', '#F2762E')).toBeLessThan(3);
    expect(shell).toMatch(/outline-offset:\s*[1-9]/);
  });

  it('never removes a focus ring anywhere in the app', () => {
    // The usual way this regresses is a well-meaning `outline: none`.
    expect(shell).not.toMatch(/outline:\s*none/);
    expect(shell).not.toMatch(/outline-style:\s*none/);
  });

  it('still gives browsers without :focus-visible a ring', () => {
    expect(shell).toMatch(/@supports not selector\(:focus-visible\)/);
  });
});

describe('the primitives the rule has to match', () => {
  it('PressableScale renders a control a keyboard can reach', async () => {
    await render(
      <PressableScale onPress={() => {}} accessibilityLabel="Withdraw">
        <Text>Withdraw</Text>
      </PressableScale>,
    );
    // react-native-web gives a Pressable tabIndex 0; the role comes from the
    // primitive itself. Both are needed for the rule to reach it.
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeTruthy();
  });

  it('an icon-only button is still a named, reachable control', async () => {
    await render(<PressableScale onPress={() => {}} accessibilityLabel="Notifications" />);
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
  });

  it('a link built on the primitive keeps its own role', async () => {
    await render(
      <PressableScale onPress={() => {}} accessibilityRole="link" accessibilityLabel="Terms">
        <Text>Terms</Text>
      </PressableScale>,
    );
    expect(screen.getByRole('link', { name: 'Terms' })).toBeTruthy();
  });

  it('the ScreenHeader back control is reachable and named', async () => {
    await render(<ScreenHeader title="Escrow" />);
    expect(screen.getByLabelText('Go back')).toBeTruthy();
  });

  it('Toggle renders a switch, which the browser focuses natively', async () => {
    await render(<Toggle value={false} onValueChange={() => {}} />);
    expect(screen.getByRole('switch')).toBeTruthy();
  });

  it('a container without onPress is not made focusable, so the ring cannot land on a card', async () => {
    await render(
      <PressableScale>
        <Text>just a card</Text>
      </PressableScale>,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
