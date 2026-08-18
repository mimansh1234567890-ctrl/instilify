import { validateEnv } from '../env.validation';

/**
 * A misconfigured rate must stop the boot, not the first funding: escrows
 * snapshot the rate, so anything funded in between keeps the wrong price
 * permanently.
 */
const base = () => ({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'a-sufficiently-long-test-secret-value-1234567890',
});

describe('PLATFORM_FEE_BPS validation', () => {
  it('is optional, so an existing deployment keeps its economics untouched', () => {
    expect(() => validateEnv(base())).not.toThrow();
  });

  it('accepts a whole number of basis points', () => {
    expect(() => validateEnv({ ...base(), PLATFORM_FEE_BPS: '250' })).not.toThrow();
  });

  it('refuses a fractional rate', () => {
    expect(() => validateEnv({ ...base(), PLATFORM_FEE_BPS: '2.5' })).toThrow(/whole number/);
  });

  it('refuses a non-numeric rate', () => {
    expect(() => validateEnv({ ...base(), PLATFORM_FEE_BPS: '5%' })).toThrow(/whole number/);
  });

  it('refuses a rate that is almost certainly a typo', () => {
    // 5000 bps is 50% — the shape of someone typing basis points as percent.
    expect(() => validateEnv({ ...base(), PLATFORM_FEE_BPS: '5000' })).toThrow(/maximum/);
  });
});

/**
 * The key that protects two-factor secrets. Production must not start without
 * it: a missing key means either no 2FA or, worse, a silent plaintext fallback.
 */
describe('TWO_FACTOR_ENCRYPTION_KEY validation', () => {
  const STRONG = 'a'.repeat(48);
  const prod = (extra: Record<string, string> = {}) => ({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:pw@db.internal:5432/instilify',
    JWT_SECRET: STRONG,
    CASHFREE_CLIENT_ID: 'cf_client_xxx',
    CASHFREE_CLIENT_SECRET: 'cf_secret_xxx',
    METRICS_TOKEN: 'metrics-token',
    CORS_ORIGIN: 'https://app.instilify.com',
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'user',
    SMTP_PASS: 'pass',
    S3_BUCKET: 'instilify-prod',
    S3_ACCESS_KEY_ID: 'AKIAEXAMPLE',
    S3_SECRET_ACCESS_KEY: 'secret',
    TWO_FACTOR_ENCRYPTION_KEY: 'b'.repeat(48),
    ...extra,
  });

  it('refuses to start production without it', () => {
    const env = prod();
    delete (env as Record<string, unknown>).TWO_FACTOR_ENCRYPTION_KEY;
    expect(() => validateEnv(env)).toThrow(/TWO_FACTOR_ENCRYPTION_KEY is required/);
  });

  it('refuses a key short enough to be weak once hashed', () => {
    expect(() => validateEnv(prod({ TWO_FACTOR_ENCRYPTION_KEY: 'short' })))
      .toThrow(/at least 32 characters/);
  });

  it('refuses reuse of the JWT secret', () => {
    expect(() => validateEnv(prod({ TWO_FACTOR_ENCRYPTION_KEY: STRONG })))
      .toThrow(/must not be the same value as JWT_SECRET/);
  });

  it('accepts a distinct key of sufficient length', () => {
    expect(() => validateEnv(prod())).not.toThrow();
  });

  it('does not require it outside production, so nobody enrols against a repo key', () => {
    expect(() => validateEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://instilify:pw@localhost:5433/instilify',
      JWT_SECRET: STRONG,
    })).not.toThrow();
  });
});
