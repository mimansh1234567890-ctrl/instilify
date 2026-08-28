import { fireEvent, render, screen } from '@testing-library/react-native';

import { ReasonPrompt } from '../ReasonPrompt';

/**
 * Asking someone why, on a platform where `Alert.prompt` does not exist.
 *
 * That member is iOS-only, and the two places that reached for it failed in
 * opposite directions: filing a dispute was written `Alert.prompt?.(…)` so the
 * button did nothing at all, and declining an application fell through to doing
 * it immediately with no dialog. One control was dead and the other dangerous.
 *
 * These press and type rather than reaching into state, because everything that
 * matters here — that an empty reason cannot be sent, that what is typed is
 * trimmed, that closing forgets it — is something a person can observe.
 */
const base = {
  visible: true,
  title: 'End this deal',
  description: 'Nothing moves until the other party agrees.',
  placeholder: 'Why this deal is ending',
  confirmLabel: 'Send proposal',
  onSubmit: jest.fn(),
  onCancel: jest.fn(),
};

beforeEach(() => jest.clearAllMocks());

describe('what it will accept', () => {
  it('will not send an empty reason', async () => {
    await render(<ReasonPrompt {...base} />);
    await fireEvent.press(screen.getByLabelText('Send proposal'));

    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it('will not send whitespace dressed up as a reason', async () => {
    await render(<ReasonPrompt {...base} />);
    await fireEvent.changeText(screen.getByPlaceholderText('Why this deal is ending'), '     ');
    await fireEvent.press(screen.getByLabelText('Send proposal'));

    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it('sends the reason trimmed, because the server measures its length', async () => {
    // `ProposeDto` validates 3–1000 characters. Sending the padding would let a
    // reason pass here and be refused there.
    await render(<ReasonPrompt {...base} />);
    await fireEvent.changeText(screen.getByPlaceholderText('Why this deal is ending'), '  brief changed  ');
    await fireEvent.press(screen.getByLabelText('Send proposal'));

    expect(base.onSubmit).toHaveBeenCalledWith('brief changed');
  });

  it('says what is missing once they have started, not before', async () => {
    await render(<ReasonPrompt {...base} />);
    // An empty box is not a mistake yet.
    expect(screen.queryByText(/at least 3 characters/i)).toBeNull();

    await fireEvent.changeText(screen.getByPlaceholderText('Why this deal is ending'), 'no');
    expect(screen.getByText(/at least 3 characters/i)).toBeTruthy();
  });
});

describe('closing it', () => {
  it('cancels without sending anything', async () => {
    await render(<ReasonPrompt {...base} />);
    await fireEvent.changeText(screen.getByPlaceholderText('Why this deal is ending'), 'changed my mind');
    await fireEvent.press(screen.getByLabelText('Cancel'));

    expect(base.onCancel).toHaveBeenCalled();
    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it('does not show the last reason to whoever opens it next', async () => {
    // The same prompt serves every deal on the screen. A reason left behind
    // would appear under a different deal's heading.
    const view = await render(<ReasonPrompt {...base} />);
    await fireEvent.changeText(screen.getByPlaceholderText('Why this deal is ending'), 'scope creep');

    await view.rerender(<ReasonPrompt {...base} visible={false} />);
    await view.rerender(<ReasonPrompt {...base} visible />);

    expect(screen.getByPlaceholderText('Why this deal is ending').props.value).toBe('');
  });
});

describe('while it is working', () => {
  it('cannot be submitted twice', async () => {
    // One tap is one request; a second while the first is in flight would
    // propose the same cancellation again.
    await render(<ReasonPrompt {...base} submitting />);
    await fireEvent.changeText(screen.getByPlaceholderText('Why this deal is ending'), 'brief changed');
    await fireEvent.press(screen.getByLabelText('Send proposal'));

    expect(base.onSubmit).not.toHaveBeenCalled();
  });
});
