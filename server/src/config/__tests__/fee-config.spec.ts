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
    SOCIAL_ENCRYPTION_KEY: 'c'.repeat(48),
    COMMERCE_ENCRYPTION_KEY: 'e'.repeat(48),
    REDIS_URL: 'redis://cache.internal:6379',
    PUBLIC_URL: 'https://api.instilify.com',
  SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1',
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

/**
 * Two variables that a production server would otherwise start without, and
 * then fail on in ways nobody would attribute to configuration.
 */
describe('production infrastructure that must not fall back to localhost', () => {
  const STRONG = 'a'.repeat(48);
  const prod = (over: Record<string, string | undefined> = {}) => {
    const env: Record<string, string | undefined> = {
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
      SOCIAL_ENCRYPTION_KEY: 'c'.repeat(48),
      COMMERCE_ENCRYPTION_KEY: 'e'.repeat(48),
      REDIS_URL: 'redis://cache.internal:6379',
      PUBLIC_URL: 'https://api.instilify.com',
  SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1',
      ...over,
    };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
    return env;
  };

  it('refuses to start without Redis', () => {
    // It holds pending-auth tickets, step-up proofs and the login lockout —
    // the server would start and then fail second-factor sign-ins.
    expect(() => validateEnv(prod({ REDIS_URL: undefined }))).toThrow(/REDIS_URL is required/);
  });

  it('refuses a Redis pointed at localhost', () => {
    expect(() => validateEnv(prod({ REDIS_URL: 'redis://localhost:6380' })))
      .toThrow(/REDIS_URL points at localhost/);
  });

  it('refuses to start without a public URL', () => {
    // Signed receipt and earnings-proof links are built from it.
    expect(() => validateEnv(prod({ PUBLIC_URL: undefined }))).toThrow(/PUBLIC_URL is required/);
  });

  it('refuses a public URL pointed at localhost', () => {
    // The failure mode is confident, signed, permanently broken links.
    expect(() => validateEnv(prod({ PUBLIC_URL: 'http://localhost:3001' })))
      .toThrow(/PUBLIC_URL points at localhost/);
  });

  it('refuses a public URL that is not https', () => {
    expect(() => validateEnv(prod({ PUBLIC_URL: 'http://api.instilify.com' })))
      .toThrow(/must be https/);
  });

  it('accepts a fully configured production environment', () => {
    expect(() => validateEnv(prod())).not.toThrow();
  });
});

/**
 * Production must not run without somewhere for exceptions to go.
 */
describe('SENTRY_DSN in production', () => {
  const prodEnv = (over: Record<string, string | undefined> = {}) => {
    const env: Record<string, string | undefined> = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pw@db.internal:5432/instilify',
      JWT_SECRET: 'a'.repeat(48),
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
      SOCIAL_ENCRYPTION_KEY: 'c'.repeat(48),
      COMMERCE_ENCRYPTION_KEY: 'e'.repeat(48),
      REDIS_URL: 'redis://cache.internal:6379',
      PUBLIC_URL: 'https://api.instilify.com',
      SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1',
      ...over,
    };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
    return env;
  };

  it('refuses to start without it', () => {
    // The reporter falls back to the console, which on a server is a place
    // that cannot alert anyone — the failure would be silent by construction.
    expect(() => validateEnv(prodEnv({ SENTRY_DSN: undefined }))).toThrow(/SENTRY_DSN is required/);
  });

  it('refuses a DSN that is not https', () => {
    expect(() => validateEnv(prodEnv({ SENTRY_DSN: 'http://key@example.com/1' })))
      .toThrow(/must be an https DSN/);
  });

  it('accepts a valid DSN', () => {
    expect(() => validateEnv(prodEnv())).not.toThrow();
  });

  it('stays optional outside production', () => {
    // A developer should not need a Sentry project to run the server.
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://instilify:pw@localhost:5433/instilify',
        JWT_SECRET: 'a'.repeat(48),
      }),
    ).not.toThrow();
  });
});
