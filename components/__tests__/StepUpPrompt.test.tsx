import { fireEvent, render, screen } from '@testing-library/react-native';

import { StepUpPrompt } from '../StepUpPrompt';

/**
 * What a person can actually do with the confirmation prompt.
 *
 * These press buttons and type into fields rather than reaching into state:
 * the properties that matter — that a password is not offered to an account
 * with a second factor, that nothing typed survives closing, that one tap is
 * one request — are all things a user can observe, and a test that asserted
 * them through internals would keep passing while the screen broke.
 */
const base = {
  visible: true,
  action: 'DISABLE_TWO_FACTOR' as const,
  title: 'Turn off two-factor?',
  description: 'This removes an extra layer of protection.',
  confirmLabel: 'Turn off two-factor',
  submitting: false,
  error: null,
  onSubmit: jest.fn(),
  onCancel: jest.fn(),
};

beforeEach(() => jest.clearAllMocks());

describe('what it asks for', () => {
  it('names the action it is confirming', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled />);
    // So a confirmation can never read as general-purpose.
    expect(screen.getByText(/turning off two-factor authentication/i)).toBeTruthy();
    expect(screen.getByText('Turn off two-factor?')).toBeTruthy();
  });

  it('asks for an authenticator code when the account has a second factor', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled />);
    expect(screen.getByLabelText(/six digit code/i)).toBeTruthy();
    // Offering a password here would let the strongest protection be removed
    // with the weakest credential an attacker is likeliest to hold.
    expect(screen.queryByLabelText(/your password/i)).toBeNull();
  });

  it('asks for the password when that is the only factor', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled={false} />);
    expect(screen.getByLabelText(/your password/i)).toBeTruthy();
    expect(screen.queryByLabelText(/six digit code/i)).toBeNull();
  });

  it('offers a recovery code as an alternative to the authenticator', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled />);
    await fireEvent.press(screen.getByText(/use a recovery code instead/i));
    expect(screen.getByLabelText(/recovery code/i)).toBeTruthy();
  });
});

describe('submitting', () => {
  it('sends the code the user typed', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled />);
    await fireEvent.changeText(screen.getByLabelText(/six digit code/i), '123456');
    await fireEvent.press(screen.getByLabelText('Turn off two-factor'));

    expect(base.onSubmit).toHaveBeenCalledWith({ code: '123456' });
  });

  it('sends the password when that is the factor', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled={false} />);
    await fireEvent.changeText(screen.getByLabelText(/your password/i), 'hunter2');
    await fireEvent.press(screen.getByLabelText('Turn off two-factor'));

    expect(base.onSubmit).toHaveBeenCalledWith({ password: 'hunter2' });
  });

  it('refuses a partial code', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled />);
    await fireEvent.changeText(screen.getByLabelText(/six digit code/i), '123');
    await fireEvent.press(screen.getByLabelText('Turn off two-factor'));

    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it('sends nothing when nothing has been typed', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled />);
    await fireEvent.press(screen.getByLabelText('Turn off two-factor'));
    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it('makes one request out of two rapid taps', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled submitting />);
    const button = screen.getByLabelText('Turn off two-factor');

    await fireEvent.press(button);
    await fireEvent.press(button);

    // A second tap arriving during the request would spend a recovery code
    // twice, so this is guarded rather than merely styled as disabled.
    expect(base.onSubmit).not.toHaveBeenCalled();
  });

  it('says what it is doing while the request is in flight', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled submitting />);
    // The operation actually running, not a percentage.
    expect(screen.getByText('Verifying…')).toBeTruthy();
  });
});

describe('when the factor is refused', () => {
  it('shows the reason and stays open so the user can retry', async () => {
    await render(
      <StepUpPrompt {...base} twoFactorEnabled error="That code is not valid. Please try again." />,
    );

    expect(screen.getByText(/that code is not valid/i)).toBeTruthy();
    // Still asking, so a mistyped digit does not cost the whole flow.
    expect(screen.getByLabelText(/six digit code/i)).toBeTruthy();
  });

  it('does not call onSubmit merely because an error was shown', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled error="Nope" />);
    expect(base.onSubmit).not.toHaveBeenCalled();
  });
});

describe('what it leaves behind', () => {
  it('clears a typed password when it closes', async () => {
    const { rerender } = await render(<StepUpPrompt {...base} twoFactorEnabled={false} />);
    await fireEvent.changeText(screen.getByLabelText(/your password/i), 'hunter2');

    await rerender(<StepUpPrompt {...base} twoFactorEnabled={false} visible={false} />);
    await rerender(<StepUpPrompt {...base} twoFactorEnabled={false} visible />);

    // A password left in state would sit in memory long after the decision it
    // belonged to, and appear pre-filled for a different action next time.
    expect(screen.getByLabelText(/your password/i).props.value).toBe('');
  });

  it('clears a typed code when it closes', async () => {
    const { rerender } = await render(<StepUpPrompt {...base} twoFactorEnabled />);
    await fireEvent.changeText(screen.getByLabelText(/six digit code/i), '123456');

    await rerender(<StepUpPrompt {...base} twoFactorEnabled visible={false} />);
    await rerender(<StepUpPrompt {...base} twoFactorEnabled visible />);

    expect(screen.getByLabelText(/six digit code/i).props.value).toBe('');
  });

  it('starts on the authenticator again after being closed mid-recovery', async () => {
    const { rerender } = await render(<StepUpPrompt {...base} twoFactorEnabled />);
    await fireEvent.press(screen.getByText(/use a recovery code instead/i));
    await fireEvent.changeText(screen.getByLabelText(/recovery code/i), 'abcde-fghij');

    await rerender(<StepUpPrompt {...base} twoFactorEnabled visible={false} />);
    await rerender(<StepUpPrompt {...base} twoFactorEnabled visible />);

    expect(screen.getByLabelText(/six digit code/i)).toBeTruthy();
    expect(screen.queryByLabelText(/recovery code/i)).toBeNull();
  });

  it('holds no proof of its own — it only reports the factor upward', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled />);
    await fireEvent.changeText(screen.getByLabelText(/six digit code/i), '123456');
    await fireEvent.press(screen.getByLabelText('Turn off two-factor'));

    // The caller spends the proof on the operation it belongs to; a proof kept
    // here would outlive the decision the user actually made.
    const [passed] = base.onSubmit.mock.calls[0];
    expect(Object.keys(passed)).toEqual(['code']);
    expect(passed).not.toHaveProperty('stepUpToken');
  });
});

describe('cancelling', () => {
  it('reports the cancellation', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled />);
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(base.onCancel).toHaveBeenCalled();
  });

  it('cannot be cancelled mid-request', async () => {
    await render(<StepUpPrompt {...base} twoFactorEnabled submitting />);
    await fireEvent.press(screen.getByLabelText('Cancel'));
    // Leaving while the server is deciding would strand the operation.
    expect(base.onCancel).not.toHaveBeenCalled();
  });
});
