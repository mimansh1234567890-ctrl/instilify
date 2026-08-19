import { canSubmit, factorFor, messageFor, withStepUp } from '../stepUp';

jest.mock('../api', () => ({
  api: { stepUp: jest.fn() },
}));

const { api } = require('../api');

/**
 * The rules three screens share. Written as the mistakes they prevent, because
 * a copy of this logic that drifted would be the one that quietly offered a
 * password to an account protected by a second factor.
 */
describe('which factor to ask for', () => {
  it('asks for the authenticator when the account has one', () => {
    // The server refuses a password here; offering it would only produce an
    // option that always fails.
    expect(factorFor(true)).toBe('totp');
  });

  it('asks for the password when that is all the account has', () => {
    expect(factorFor(false)).toBe('password');
  });
});

describe('whether there is enough to submit', () => {
  it('needs a full six digits, not a partial code', () => {
    expect(canSubmit('totp', { code: '12345' })).toBe(false);
    expect(canSubmit('totp', { code: '123456' })).toBe(true);
  });

  it('rejects a non-numeric code', () => {
    expect(canSubmit('totp', { code: 'abcdef' })).toBe(false);
  });

  it('accepts a recovery code of any shape the user typed', () => {
    expect(canSubmit('totp', { recoveryCode: 'abcde-fghij' })).toBe(true);
    expect(canSubmit('totp', { recoveryCode: '   ' })).toBe(false);
  });

  it('needs a password when that is the factor', () => {
    expect(canSubmit('password', {})).toBe(false);
    expect(canSubmit('password', { password: 'x' })).toBe(true);
  });
});

describe('running an operation behind a proof', () => {
  beforeEach(() => jest.clearAllMocks());

  it('obtains a proof for the requested action and spends it', async () => {
    api.stepUp.mockResolvedValue({ stepUpToken: 'proof-1', expiresAt: 'later' });
    const operation = jest.fn().mockResolvedValue('done');

    const result = await withStepUp('DISABLE_TWO_FACTOR', { code: '123456' }, operation);

    expect(api.stepUp).toHaveBeenCalledWith('DISABLE_TWO_FACTOR', { code: '123456' });
    expect(operation).toHaveBeenCalledWith('proof-1');
    expect(result).toBe('done');
  });

  it('never hands the proof back to the caller', async () => {
    api.stepUp.mockResolvedValue({ stepUpToken: 'proof-2', expiresAt: 'later' });
    // Returning it would leave a handle a screen could hold or reuse for
    // something the user never agreed to.
    const result = await withStepUp('REGENERATE_RECOVERY_CODES', { code: '123456' }, async () => ({
      recoveryCodes: ['a'],
    }));
    expect(JSON.stringify(result)).not.toContain('proof-2');
  });

  it('does not run the operation when the factor is refused', async () => {
    api.stepUp.mockRejectedValue(new Error('That code is not valid'));
    const operation = jest.fn();

    await expect(withStepUp('DISABLE_TWO_FACTOR', { code: '000000' }, operation)).rejects.toThrow();
    // The sensitive thing must not happen on a failed confirmation.
    expect(operation).not.toHaveBeenCalled();
  });

  it('passes the action through unchanged, so one proof cannot serve another', async () => {
    api.stepUp.mockResolvedValue({ stepUpToken: 'p', expiresAt: 'later' });
    await withStepUp('CHANGE_PAYOUT_ACCOUNT', { password: 'pw' }, async () => null);
    expect(api.stepUp).toHaveBeenCalledWith('CHANGE_PAYOUT_ACCOUNT', { password: 'pw' });
  });
});

describe('what the user is told', () => {
  it('explains a lockout and offers the way out', () => {
    expect(messageFor(new Error('Too many incorrect codes'))).toMatch(/recovery code/i);
  });

  it('explains an expiry', () => {
    expect(messageFor(new Error('This sign-in attempt has expired'))).toMatch(/confirm again/i);
  });

  it('explains a network failure without blaming the code', () => {
    expect(messageFor(new Error('network request failed'))).toMatch(/connection/i);
  });

  it('falls back to something actionable rather than repeating the server', () => {
    // The server's generic refusal is identical for every failure by design,
    // so echoing it would tell the user nothing.
    const msg = messageFor(new Error('Confirm your identity again to continue'));
    expect(msg).toMatch(/try again/i);
  });

  it('says nothing about which condition failed', () => {
    const msg = messageFor(new Error('Confirm your identity again to continue'));
    expect(msg).not.toMatch(/wrong user|wrong action|already consumed/i);
  });
});
