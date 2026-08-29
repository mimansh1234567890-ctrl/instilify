/* The motion barrel pulls Appear, which needs more of reanimated than the test
   environment provides. These four are everything ScreenHeader's import graph
   touches. */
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

import { fireEvent, render, screen } from '@testing-library/react-native';

import { ScreenHeader } from '../ScreenHeader';

/**
 * Eighty-nine of 109 screens wrote their own header, using five different sizes
 * for the same thing, and none of them announced a heading. Measured across
 * sixteen screens: three headings in total.
 */
describe('ScreenHeader', () => {
  beforeEach(() => jest.clearAllMocks());

  it('announces the screen title as a heading', async () => {
    await render(<ScreenHeader title="Escrow" />);

    expect(screen.getByRole('header', { name: 'Escrow' })).toBeTruthy();
  });

  it('gives the back control a name a screen reader can use', async () => {
    await render(<ScreenHeader title="Escrow" />);

    expect(screen.getByLabelText('Go back')).toBeTruthy();
  });

  it('goes back when pressed', async () => {
    await render(<ScreenHeader title="Escrow" />);

    await fireEvent.press(screen.getByLabelText('Go back'));

    expect(mockBack).toHaveBeenCalled();
  });

  it('takes a screen that has nowhere to go back to', async () => {
    await render(<ScreenHeader title="Home" onBack={null} />);

    expect(screen.queryByLabelText('Go back')).toBeNull();
    expect(screen.getByRole('header', { name: 'Home' })).toBeTruthy();
  });
});
