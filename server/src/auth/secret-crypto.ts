import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Encryption for secrets the server must be able to read back.
 *
 * A TOTP secret is not a password: verifying a code requires the original
 * value, so it cannot be hashed. It therefore has to be encrypted, and the key
 * has to live somewhere other than the database it protects — otherwise one
 * dump yields both halves and the second factor is decorative.
 *
 * AES-256-GCM because it authenticates as well as encrypts: a tampered
 * ciphertext fails to decrypt rather than yielding a different secret. Nothing
 * here is invented; it is node's own crypto with a random IV per record.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // 96 bits, the size GCM is specified for
const VERSION = 'v1';

/**
 * Derives the 32-byte key from the configured value.
 *
 * SHA-256 of the configured string, so an operator can supply a passphrase of
 * any length and still get a correctly sized key. This is deliberately *not* a
 * password KDF: the input is expected to be a high-entropy generated value, not
 * something a human chose, and stretching it would only slow down boot.
 */
function keyFrom(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

export function encryptSecret(plaintext: string, key: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyFrom(key), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
}

/**
 * Fails closed.
 *
 * A wrong key, a truncated record or a tampered ciphertext all throw. The
 * caller must not treat that as "no 2FA configured" and let the login through —
 * that would turn a key-rotation mistake into an authentication bypass.
 */
export function decryptSecret(stored: string, key: string): string {
  const parts = stored.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('Stored secret is not in the expected encrypted format');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = createDecipheriv(ALGORITHM, keyFrom(key), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/**
 * Recovery codes are hashed, not encrypted: nothing ever needs to read one
 * back, only to check whether a presented code matches.
 *
 * SHA-256 rather than bcrypt because these are generated at full entropy
 * rather than chosen by a person. There is no dictionary to defend against, and
 * a slow hash on a login path is a denial-of-service surface.
 */
export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(normaliseRecoveryCode(code)).digest('hex');
}

/** Case and separators are presentation; the code is the characters. */
export function normaliseRecoveryCode(code: string): string {
  return code.trim().toLowerCase().replace(/[\s-]/g, '');
}

/**
 * Compares two hashes without leaking where they first differ.
 *
 * The timing signal on a 32-byte hash comparison is small, but this is the
 * kind of thing that is free to do correctly and awkward to retrofit.
 */
export function hashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Recovery codes, generated from the CSPRNG.
 *
 * Crockford-ish alphabet with the ambiguous characters removed, because these
 * get written down and read back by a person under stress. Ten characters from
 * a 32-symbol alphabet is fifty bits — far beyond guessing, and the
 * failed-attempt limit covers the rest.
 */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(10);
    let code = '';
    for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
    codes.push(`${code.slice(0, 5)}-${code.slice(5)}`);
  }
  return codes;
}
