/* Reanimated reaches for the native worklets module the moment it is imported,
   which Jest's node environment has none of — and the package's own mock entry
   imports the real index on the way in. So the four pieces this component uses
   are stubbed directly. */
jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (C: any) => C },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withSpring: (v: number) => v,
  };
});
jest.mock('../motion/useReducedMotion', () => ({ useReducedMotion: () => false }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
}));

import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { PressableScale } from '../motion/PressableScale';

/**
 * react-native-web gives a Pressable `tabIndex=0` and no role, so a control
 * built on this reached a screen reader as focusable text with nothing to say
 * it could be pressed. Measured across eight creator screens before the fix:
 * 198 operable controls, 25 carrying a role. After: 192.
 */
describe('PressableScale accessibility', () => {
  it('announces itself as a button when it does something', async () => {
    await render(
      <PressableScale onPress={() => {}}>
        <Text>Send Application</Text>
      </PressableScale>,
    );

    // What a screen reader would find: a button, named by its own label.
    expect(screen.getByRole('button', { name: 'Send Application' })).toBeTruthy();
  });

  it('stays unlabelled when it is only a container', async () => {
    // Used as a plain wrapper — a colour swatch, a card holding its own
    // buttons. Calling those buttons would be its own lie.
    await render(
      <PressableScale>
        <Text>Just a box</Text>
      </PressableScale>,
    );

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lets a caller that knows better win', async () => {
    await render(
      <PressableScale onPress={() => {}} accessibilityRole="link">
        <Text>Create one</Text>
      </PressableScale>,
    );

    expect(screen.getByRole('link')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
