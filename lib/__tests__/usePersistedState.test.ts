import { scopedKey } from '../usePersistedState';

describe('scopedKey', () => {
  it('namespaces a key to the account', () => {
    expect(scopedKey('instilify.campaigns', 'sarah@example.com')).toBe('instilify.campaigns.sarah_example.com');
  });

  it('falls back to guest when signed out', () => {
    expect(scopedKey('instilify.campaigns', undefined)).toBe('instilify.campaigns.guest');
  });

  it('produces different keys for different accounts', () => {
    // This is what stops one account seeing another's data on a shared device.
    const a = scopedKey('instilify.threads', 'a@example.com');
    const b = scopedKey('instilify.threads', 'b@example.com');
    expect(a).not.toBe(b);
  });

  it('strips characters SecureStore keys cannot hold', () => {
    // SecureStore allows alphanumerics, ".", "-" and "_" only.
    const key = scopedKey('instilify.chat', 'user+tag@ex ample.com/path');
    expect(key).toMatch(/^[a-zA-Z0-9._-]+$/);
  });
});
