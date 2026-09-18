/**
 * Environment for the e2e run, set before any module is imported.
 *
 * ConfigModule validates at import time, so these cannot wait for beforeAll.
 * The database points at the throwaway `instilify_e2e`, never the dev one —
 * the suites truncate freely, so this must not be a database anyone cares
 * about. CI provisions it; locally, `npm run test:e2e` expects it to exist
 * (see the README's testing section).
 */
process.env.DATABASE_URL =
  process.env.E2E_DATABASE_URL ??
  'postgresql://instilify:instilify_dev_2026@localhost:5433/instilify_e2e?schema=public';
// `directUrl` in the schema fails validation when this is unset, and the test
// database has no pooler in front of it.
process.env.DIRECT_DATABASE_URL = process.env.DATABASE_URL;

process.env.REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6380';
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'e2e-test-secret-not-for-production';
process.env.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? '15m';
process.env.NODE_ENV = 'test';

/*
 * Hashing is most of this suite's runtime, and it is not what the suite is for.
 * Four is the lowest bcrypt accepts; `BCRYPT_COST` refuses anything under 12
 * outside a test environment, so this cannot escape into production.
 */
process.env.BCRYPT_COST = '4';
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '25888'; // dummy port to fail fast

/**
 * Cashfree credentials for the webhook signature only.
 *
 * These are not real and reach no Cashfree server: the outbound calls go
 * through MockPaymentProvider. What the secret buys is the ability to run the
 * *real* `CashfreeProvider.verifyWebhook` against payloads the test signs, so
 * the authentication on the money-moving endpoint is exercised rather than
 * mocked out. It must match MOCK_WEBHOOK_SECRET in payment-provider.mock.ts.
 */
process.env.CASHFREE_CLIENT_ID = process.env.CASHFREE_CLIENT_ID ?? 'e2e-cashfree-client-id';
process.env.CASHFREE_CLIENT_SECRET =
  process.env.CASHFREE_CLIENT_SECRET ?? 'e2e-cashfree-secret-not-for-production';

/**
 * Two-factor secrets are encrypted, and the service refuses to operate without
 * a key rather than falling back to plaintext — so the suite has to supply one.
 * A fixed test value: it protects nothing real, and a random one per run would
 * make an enrolment written in one test undecryptable in the next.
 */
process.env.TWO_FACTOR_ENCRYPTION_KEY ??= 'e2e-two-factor-encryption-key-not-a-real-secret';
process.env.SHIPPING_ENCRYPTION_KEY ??= 'e2e-shipping-encryption-key-not-a-real-secret';

/**
 * Partnership-ad authorisation codes are encrypted with the same key as social
 * tokens, and `PartnershipsService` refuses to operate without one rather than
 * writing a credential to a column in plaintext. So the suite supplies it, for
 * the same reason as the two above.
 */
process.env.SOCIAL_ENCRYPTION_KEY ??= 'e2e-social-encryption-key-not-a-real-secret';

/* A store’s webhook signing key is encrypted under its own key, like the
   social tokens and the shipping addresses beside it. */
process.env.COMMERCE_ENCRYPTION_KEY ??= 'e2e-commerce-encryption-key-not-a-real-secret';

/**
 * Rate limiting off, effectively.
 *
 * The counter is in Redis now, so it survives each application this suite
 * constructs — and fifty-one suites driving six hundred requests from one
 * address is not a caller any limit is meant to describe. `requestsPerMinute`
 * in `app.module` only reads this when NODE_ENV is test, so it cannot escape.
 */
process.env.THROTTLE_LIMIT = process.env.THROTTLE_LIMIT ?? '1000000';
