import { readFileSync } from 'fs';
import { join } from 'path';
import { validateEnv } from '../env.validation';

/**
 * Binds the placeholder guard to the file it exists to guard against.
 *
 * The guard once held `changeme` and `change_me` while `.env.example` shipped
 * `change-me-in-production-use-openssl-rand-base64-64`. It matched neither, and
 * at 50 characters it cleared the length check as well — so copying the example
 * file and setting NODE_ENV=production started the server with a signing key
 * anyone could read in the repository.
 *
 * A hand-maintained list of spellings will drift again. Reading the real file
 * means it cannot: whatever `.env.example` ships must be refused in production.
 */

const EXAMPLE = join(__dirname, '..', '..', '..', '.env.example');

/** The variables whose value is key material — a leak of any is a full compromise. */
const KEY_MATERIAL = [
  'JWT_SECRET',
  'TWO_FACTOR_ENCRYPTION_KEY',
  'SOCIAL_ENCRYPTION_KEY',
  'COMMERCE_ENCRYPTION_KEY',
];

function exampleValues(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(EXAMPLE, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

/** A production environment that is valid apart from the one key under test. */
function prodEnv(): Record<string, string> {
  return {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://u:p@db.internal:5432/instilify',
    DIRECT_DATABASE_URL: 'postgresql://u:p@db.internal:5432/instilify',
    REDIS_URL: 'redis://cache.internal:6379',
    JWT_SECRET: 'Jq4h8ZzT1nWx7YbK3vLpR9sDfG2mCeAu6XyQ0NhVtEo=',
    TWO_FACTOR_ENCRYPTION_KEY: 'Bn5kPw2XcVr8TgYh4LqZs7DjF1MoAe6UiRy3NbKtWvQ=',
    SOCIAL_ENCRYPTION_KEY: 'Zx9CvBn3MaSdF7GhJ2KlQw5ErTy8UiOp1AsDfGh4JkL=',
    COMMERCE_ENCRYPTION_KEY: 'Qw8ErTy2UiOp5AsDf9GhJk3LzXc6VbNm1QaZ4WsXe=',
    CASHFREE_CLIENT_ID: 'cf-live-id',
    CASHFREE_CLIENT_SECRET: 'cf-live-key',
    METRICS_TOKEN: 'a-real-scrape-token-value-here',
    CORS_ORIGIN: 'https://instilify.com',
    PUBLIC_URL: 'https://api.instilify.com',
    SENTRY_DSN: 'https://abc@o1.ingest.sentry.io/2',
    SMTP_HOST: 'smtp.provider.com',
    SMTP_USER: 'apikey',
    SMTP_PASS: 'a-real-smtp-password',
    S3_BUCKET: 'instilify-prod',
    S3_ACCESS_KEY_ID: 'a-real-access-key-id',
    S3_SECRET_ACCESS_KEY: 'a-real-secret-access-key',
  };
}

describe('the values shipped in .env.example', () => {
  it('has a control that passes, so a rejection below means something', () => {
    expect(() => validateEnv(prodEnv())).not.toThrow();
  });

  const values = exampleValues();

  for (const key of KEY_MATERIAL) {
    const shipped = values[key];

    // An empty slot is the correct thing for .env.example to carry; there is
    // nothing to reject, and `require()` already covers absence.
    const t = shipped ? it : it.skip;

    t(`are refused in production for ${key}`, () => {
      expect(() => validateEnv({ ...prodEnv(), [key]: shipped })).toThrow();
    });
  }

  it('refuses the JWT placeholder this repository actually ships', () => {
    // Named explicitly rather than only through the loop above: this exact
    // string is the one that got through, and it should fail loudly if the
    // example file is ever edited to reintroduce it under another spelling.
    expect(() =>
      validateEnv({
        ...prodEnv(),
        JWT_SECRET: 'change-me-in-production-use-openssl-rand-base64-64',
      }),
    ).toThrow(/JWT_SECRET looks like a development placeholder/);
  });

  it('refuses the same placeholder however it is punctuated', () => {
    for (const spelling of ['change_me_in_production', 'CHANGE ME IN PRODUCTION', 'Change.Me.In.Production', 'changeme-now']) {
      expect(() => validateEnv({ ...prodEnv(), JWT_SECRET: `${spelling}-0123456789012345` })).toThrow(
        /development placeholder/,
      );
    }
  });

  it('refuses a pasted placeholder in either encryption key too', () => {
    const placeholder = 'change-me-in-production-use-openssl-rand-base64-64';
    expect(() => validateEnv({ ...prodEnv(), TWO_FACTOR_ENCRYPTION_KEY: placeholder })).toThrow(
      /TWO_FACTOR_ENCRYPTION_KEY looks like a development placeholder/,
    );
    expect(() => validateEnv({ ...prodEnv(), SOCIAL_ENCRYPTION_KEY: placeholder })).toThrow(
      /SOCIAL_ENCRYPTION_KEY looks like a development placeholder/,
    );
  });

  it('still accepts a real generated key, so the guard is not simply refusing everything', () => {
    // openssl rand -base64 48, three times over — none may be mistaken for a
    // placeholder.
    for (const key of ['JWT_SECRET', 'TWO_FACTOR_ENCRYPTION_KEY', 'SOCIAL_ENCRYPTION_KEY']) {
      expect(() =>
        validateEnv({ ...prodEnv(), [key]: 'kP7wLm2XqZ9vNbTr4YcHs6JdFg1AoEuI3xRyQwVtKzM8pLn5' }),
      ).not.toThrow();
    }
  });
});
