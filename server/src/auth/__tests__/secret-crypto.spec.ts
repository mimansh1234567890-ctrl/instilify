import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  hashesEqual,
  normaliseRecoveryCode,
} from '../secret-crypto';

const KEY = 'a-test-encryption-key-of-reasonable-length';

describe('TOTP secret encryption', () => {
  it('round-trips a secret', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    expect(decryptSecret(encryptSecret(secret, KEY), KEY)).toBe(secret);
  });

  it('never stores the secret in the ciphertext', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    expect(encryptSecret(secret, KEY)).not.toContain(secret);
  });

  it('produces a different ciphertext every time', () => {
    // A fresh IV per record, so two users with the same secret are not
    // identifiable as such from the table.
    const a = encryptSecret('SAME', KEY);
    const b = encryptSecret('SAME', KEY);
    expect(a).not.toBe(b);
    expect(decryptSecret(a, KEY)).toBe(decryptSecret(b, KEY));
  });

  it('fails closed on the wrong key rather than returning something', () => {
    // The caller must never read a failure as "no 2FA configured" and let the
    // login through, so this has to throw rather than return null.
    const stored = encryptSecret('JBSWY3DPEHPK3PXP', KEY);
    expect(() => decryptSecret(stored, 'a-different-key-entirely')).toThrow();
  });

  it('fails closed on a tampered ciphertext', () => {
    const stored = encryptSecret('JBSWY3DPEHPK3PXP', KEY);
    const parts = stored.split(':');
    // Flip a byte of the decoded ciphertext rather than a base64 character:
    // trailing base64 bits can be ignored, so editing the last character may
    // decode to the identical bytes and prove nothing.
    const raw = Buffer.from(parts[3], 'base64');
    raw[0] ^= 0xff;
    parts[3] = raw.toString('base64');
    // GCM authenticates, so this must be detected rather than silently
    // decrypting to garbage.
    expect(() => decryptSecret(parts.join(':'), KEY)).toThrow();
  });

  it('rejects a record that is not in the expected format', () => {
    expect(() => decryptSecret('JBSWY3DPEHPK3PXP', KEY)).toThrow(/expected encrypted format/);
  });
});

describe('recovery codes', () => {
  it('generates distinct codes', () => {
    const codes = generateRecoveryCodes(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
  });

  it('avoids characters a person would misread', () => {
    // These get written on paper and typed back under stress.
    for (const code of generateRecoveryCodes(20)) {
      expect(code).not.toMatch(/[0o1li]/);
    }
  });

  it('matches regardless of case and separators', () => {
    const [code] = generateRecoveryCodes(1);
    expect(hashRecoveryCode(code.toUpperCase().replace('-', ' '))).toBe(hashRecoveryCode(code));
  });

  it('normalises to the characters alone', () => {
    expect(normaliseRecoveryCode('  ABC-DE  ')).toBe('abcde');
  });

  it('compares hashes without a length or content shortcut', () => {
    const a = hashRecoveryCode('one');
    expect(hashesEqual(a, a)).toBe(true);
    expect(hashesEqual(a, hashRecoveryCode('two'))).toBe(false);
    expect(hashesEqual(a, 'ab')).toBe(false);
  });
});
