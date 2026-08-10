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
process.env.REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6380';
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'e2e-test-secret-not-for-production';
process.env.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? '15m';
process.env.NODE_ENV = 'test';
