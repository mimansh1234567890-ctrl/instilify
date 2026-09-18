import { validateEnv } from '../env.validation';

/**
 * The boot-time environment gate.
 *
 * The point of these is the production branch: every convenient default in this
 * codebase is chosen for a developer's laptop, and carrying one into production
 * is how a local shortcut becomes a live hole. A server that refuses to start
 * is the desired outcome.
 */

const STRONG_SECRET = 'a'.repeat(48);

const devBase = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://instilify:pw@localhost:5433/instilify',
  JWT_SECRET: STRONG_SECRET,
};

const prodBase = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:pw@db.internal:5432/instilify',
  JWT_SECRET: STRONG_SECRET,
  CASHFREE_CLIENT_ID: 'cf_client_xxx',
  CASHFREE_CLIENT_SECRET: 'cf_secret_xxx',
  METRICS_TOKEN: 'metrics-token',
  CORS_ORIGIN: 'https://app.instilify.com',
  SMTP_HOST: 'smtp.example.com',
  SMTP_USER: 'user',
  SMTP_PASS: 'pass',
  // Uploads have to outlive the container; without these, deliverables are
  // written to container disk and lost on the next deploy.
  S3_BUCKET: 'instilify-prod',
  S3_ACCESS_KEY_ID: 'AKIAEXAMPLE',
  S3_SECRET_ACCESS_KEY: 'secret',
  // Distinct from JWT_SECRET on purpose: reusing the signing secret would mean
  // one leak compromises both the session layer and the second factor.
  TWO_FACTOR_ENCRYPTION_KEY: 'b'.repeat(48),
  SOCIAL_ENCRYPTION_KEY: 'c'.repeat(48),
  COMMERCE_ENCRYPTION_KEY: 'e'.repeat(48),
  REDIS_URL: 'redis://cache.internal:6379',
  PUBLIC_URL: 'https://api.instilify.com',
  SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1',
};

describe('development', () => {
  it('accepts a normal local setup', () => {
    expect(() => validateEnv(devBase)).not.toThrow();
  });

  it('still demands the two things nothing works without', () => {
    expect(() => validateEnv({ ...devBase, DATABASE_URL: '' })).toThrow(/DATABASE_URL is required/);
    expect(() => validateEnv({ ...devBase, JWT_SECRET: '' })).toThrow(/JWT_SECRET is required/);
  });

  it('rejects a short signing key everywhere', () => {
    expect(() => validateEnv({ ...devBase, JWT_SECRET: 'short' })).toThrow(/at least 32 characters/);
  });

  it('does not require payment or mail credentials locally', () => {
    // Otherwise nobody could run the app without a Stripe account.
    expect(() => validateEnv(devBase)).not.toThrow();
  });
});

describe('production', () => {
  it('accepts a fully configured environment', () => {
    expect(() => validateEnv(prodBase)).not.toThrow();
  });

  it('refuses a development placeholder as the signing key', () => {
    expect(() => validateEnv({ ...prodBase, JWT_SECRET: 'dev-secret-'.padEnd(40, 'x') })).toThrow(
      /development placeholder/,
    );
  });

  it('refuses to start without payment credentials', () => {
    expect(() => validateEnv({ ...prodBase, CASHFREE_CLIENT_ID: '' })).toThrow(/CASHFREE_CLIENT_ID/);
    expect(() => validateEnv({ ...prodBase, CASHFREE_CLIENT_SECRET: '' })).toThrow(/CASHFREE_CLIENT_SECRET/);
  });

  it('refuses an unauthenticated metrics endpoint', () => {
    expect(() => validateEnv({ ...prodBase, METRICS_TOKEN: '' })).toThrow(/METRICS_TOKEN/);
  });

  it('refuses localhost leaking into production config', () => {
    expect(() => validateEnv({ ...prodBase, CORS_ORIGIN: 'http://localhost:3000' })).toThrow(/localhost/);
    expect(() =>
      validateEnv({ ...prodBase, DATABASE_URL: 'postgresql://u:p@localhost:5432/db' }),
    ).toThrow(/localhost/);
  });

  it('refuses an unset CORS origin rather than defaulting', () => {
    expect(() => validateEnv({ ...prodBase, CORS_ORIGIN: '' })).toThrow(/CORS_ORIGIN/);
  });

  it('refuses missing mail credentials, since reset would fail silently', () => {
    expect(() => validateEnv({ ...prodBase, SMTP_HOST: '' })).toThrow(/SMTP_HOST/);
  });

  it('reports every problem at once, not one per restart', () => {
    const err = (() => {
      try {
        validateEnv({ NODE_ENV: 'production' });
        return null;
      } catch (e) {
        return e as Error;
      }
    })();
    expect(err).toBeTruthy();
    // A single boot should tell an operator everything that is wrong.
    expect(err!.message).toMatch(/DATABASE_URL/);
    expect(err!.message).toMatch(/JWT_SECRET/);
    expect(err!.message).toMatch(/CASHFREE_CLIENT_ID/);
    expect(err!.message).toMatch(/SMTP_HOST/);
  });
});

describe('uploads must survive a deploy', () => {
  it.each(['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])(
    'refuses production without %s',
    (key) => {
      expect(() => validateEnv({ ...prodBase, [key]: '' })).toThrow(
        new RegExp(`${key} is required`),
      );
    },
  );

  it('refuses a production build pointed at a local MinIO', () => {
    // It would appear to work and then lose every file the moment that
    // machine went away.
    expect(() =>
      validateEnv({ ...prodBase, S3_ENDPOINT: 'http://localhost:9000' }),
    ).toThrow(/S3_ENDPOINT points at localhost/);
  });

  it('allows a non-AWS S3 endpoint that is not local', () => {
    // R2, Spaces and self-hosted MinIO are all legitimate production stores.
    expect(() =>
      validateEnv({ ...prodBase, S3_ENDPOINT: 'https://xyz.r2.cloudflarestorage.com' }),
    ).not.toThrow();
  });

  it('does not demand object storage locally', () => {
    // Otherwise nobody could run the app without an AWS account.
    expect(() => validateEnv(devBase)).not.toThrow();
  });
});
