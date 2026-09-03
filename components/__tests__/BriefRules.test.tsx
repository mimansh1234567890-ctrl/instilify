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
    // The motion barrel pulls `easing.ts`, which calls Easing.bezier at module
    // load. Without this the suite dies before a single test runs.
    Easing: { bezier: () => (t: number) => t, linear: (t: number) => t },
  };
});
jest.mock('../motion/useReducedMotion', () => ({ useReducedMotion: () => false }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
}));

import { fireEvent, render, screen } from '@testing-library/react-native';

import { BriefRules } from '../BriefRules';

/**
 * `Campaign.dos` and `Campaign.donts` have been columns, and the DTO and
 * service have accepted them, the whole time. Nothing collected them and
 * nothing showed them — so every "don't say sponsored in the caption" arrived
 * as a revision instead of as a rule.
 */
describe('BriefRules', () => {
  describe('as a creator reads it', () => {
    it('shows both lists', async () => {
      await render(<BriefRules dos={['Mention the code']} donts={['Say sponsored']} />);
      expect(screen.getByText('Mention the code')).toBeTruthy();
      expect(screen.getByText('Say sponsored')).toBeTruthy();
    });

    it('says once that there are none, rather than showing two empty headings', async () => {
      await render(<BriefRules dos={[]} donts={[]} />);
      expect(screen.getByText(/set no do’s or don’ts/)).toBeTruthy();
    });

    it('distinguishes an empty list from a missing one when the other has rules', async () => {
      // "Nothing ruled out" is a fact about the brief. A blank space is not.
      await render(<BriefRules dos={['Do this']} donts={[]} />);
      expect(screen.getByText('Nothing ruled out.')).toBeTruthy();
    });

    it('offers no way to change them', async () => {
      await render(<BriefRules dos={['Mention the code']} donts={[]} />);
      expect(screen.queryByLabelText(/^Add a/)).toBeNull();
      expect(screen.queryByLabelText(/^Remove/)).toBeNull();
    });
  });

  describe('as a brand writes it', () => {
    it('adds a rule', async () => {
      const onChange = jest.fn();
      await render(<BriefRules dos={[]} donts={[]} onChange={onChange} />);

      await fireEvent.changeText(screen.getByLabelText('Add a do rule'), 'Mention the code');
      await fireEvent.press(screen.getByLabelText('Add "Mention the code"'));

      expect(onChange).toHaveBeenCalledWith({ dos: ['Mention the code'], donts: [] });
    });

    it('will not add the same rule twice', async () => {
      // A rule repeated is a rule the creator reads twice and follows once.
      const onChange = jest.fn();
      await render(<BriefRules dos={['Mention the code']} donts={[]} onChange={onChange} />);

      await fireEvent.changeText(screen.getByLabelText('Add a do rule'), 'mention the CODE');
      await fireEvent.press(screen.getByLabelText('Add "mention the CODE"'));

      expect(onChange).not.toHaveBeenCalled();
    });

    it('will not add an empty rule', async () => {
      const onChange = jest.fn();
      await render(<BriefRules dos={[]} donts={[]} onChange={onChange} />);
      await fireEvent.changeText(screen.getByLabelText('Add a do rule'), '   ');
      // The control names why it is unavailable rather than sitting dead.
      expect(screen.getByLabelText('Add a do — write it first')).toBeTruthy();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('removes the right one when two look similar', async () => {
      const onChange = jest.fn();
      await render(
        <BriefRules dos={['Mention the code', 'Mention the discount']} donts={[]} onChange={onChange} />,
      );
      await fireEvent.press(screen.getByLabelText('Remove "Mention the discount"'));
      expect(onChange).toHaveBeenCalledWith({ dos: ['Mention the code'], donts: [] });
    });

    it('keeps the two lists apart when editing one', async () => {
      const onChange = jest.fn();
      await render(<BriefRules dos={['a']} donts={['b']} onChange={onChange} />);

      await fireEvent.changeText(screen.getByLabelText('Add a don’t rule'), 'c');
      await fireEvent.press(screen.getByLabelText('Add "c"'));

      expect(onChange).toHaveBeenCalledWith({ dos: ['a'], donts: ['b', 'c'] });
    });
  });
});
