import { withStepUp } from '../stepUp';

jest.mock('../api', () => ({
  api: { stepUp: jest.fn(), registerPayoutAccount: jest.fn() },
}));

const { api } = require('../api');

/**
 * Changing a payout destination is the one request that decides where a
 * creator's money arrives, and an access token cannot be revoked inside its
 * fifteen-minute life. These pin the ordering that makes a stolen session
 * insufficient on its own.
 */
describe('changing where payouts go', () => {
  beforeEach(() => jest.clearAllMocks());

  const details = { phone: '9999999999', vpa: 'creator@upi' };

  it('does not touch the payout account until the factor is confirmed', async () => {
    api.stepUp.mockRejectedValue(new Error('That code is not valid'));

    await expect(
      withStepUp('CHANGE_PAYOUT_ACCOUNT', { code: '000000' }, (stepUpToken) =>
        api.registerPayoutAccount({ ...details, stepUpToken }),
      ),
    ).rejects.toThrow();

    // The existing destination must be exactly as it was.
    expect(api.registerPayoutAccount).not.toHaveBeenCalled();
  });

  it('sends the proof with the change, never separately', async () => {
    api.stepUp.mockResolvedValue({ stepUpToken: 'proof-1', expiresAt: 'later' });
    api.registerPayoutAccount.mockResolvedValue({ connected: true });

    await withStepUp('CHANGE_PAYOUT_ACCOUNT', { code: '123456' }, (stepUpToken) =>
      api.registerPayoutAccount({ ...details, stepUpToken }),
    );

    expect(api.registerPayoutAccount).toHaveBeenCalledWith({ ...details, stepUpToken: 'proof-1' });
  });

  it('asks for a proof bound to this action and no other', async () => {
    api.stepUp.mockResolvedValue({ stepUpToken: 'p', expiresAt: 'later' });
    api.registerPayoutAccount.mockResolvedValue({ connected: true });

    await withStepUp('CHANGE_PAYOUT_ACCOUNT', { code: '123456' }, (t) =>
      api.registerPayoutAccount({ ...details, stepUpToken: t }),
    );

    // A proof minted to disable two-factor must never move money.
    expect(api.stepUp).toHaveBeenCalledWith('CHANGE_PAYOUT_ACCOUNT', { code: '123456' });
  });

  it('surfaces a server refusal rather than reporting success', async () => {
    api.stepUp.mockResolvedValue({ stepUpToken: 'proof-2', expiresAt: 'later' });
    // An expired or already-spent proof is refused at the payout route itself.
    api.registerPayoutAccount.mockRejectedValue(new Error('Confirm your identity again'));

    await expect(
      withStepUp('CHANGE_PAYOUT_ACCOUNT', { code: '123456' }, (t) =>
        api.registerPayoutAccount({ ...details, stepUpToken: t }),
      ),
    ).rejects.toThrow();
  });

  it('never returns the proof to the caller', async () => {
    api.stepUp.mockResolvedValue({ stepUpToken: 'proof-3', expiresAt: 'later' });
    api.registerPayoutAccount.mockResolvedValue({ connected: true, accountId: 'ben_1' });

    const result = await withStepUp('CHANGE_PAYOUT_ACCOUNT', { code: '123456' }, (t) =>
      api.registerPayoutAccount({ ...details, stepUpToken: t }),
    );

    // Nothing for a screen to hold on to or reuse for something else.
    expect(JSON.stringify(result)).not.toContain('proof-3');
  });
});
