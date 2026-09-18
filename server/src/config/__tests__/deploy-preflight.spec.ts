import { checkDatabaseUrls, preflight } from '../deploy-preflight';

const SUPABASE = 'db.abcdefgh.supabase.co';
const pooled = `postgresql://postgres:pw@${SUPABASE}:6543/postgres`;
const direct = `postgresql://postgres:pw@${SUPABASE}:5432/postgres`;

const complete = (over: Record<string, string | undefined> = {}) => {
  const env: Record<string, string | undefined> = {
    DATABASE_URL: pooled,
    DIRECT_DATABASE_URL: direct,
    REDIS_URL: 'redis://cache.internal:6379',
    JWT_SECRET: 'a'.repeat(48),
    TWO_FACTOR_ENCRYPTION_KEY: 'b'.repeat(48),
    SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1',
    PUBLIC_URL: 'https://api.instilify.com',
    CORS_ORIGIN: 'https://app.instilify.com',
    CASHFREE_CLIENT_ID: 'cf_id',
    CASHFREE_CLIENT_SECRET: 'cf_secret',
    METRICS_TOKEN: 'token',
    SMTP_HOST: 'smtp.internal',
    SMTP_USER: 'u',
    SMTP_PASS: 'p',
    S3_BUCKET: 'b',
    S3_ACCESS_KEY_ID: 'k',
    S3_SECRET_ACCESS_KEY: 's',
    SOCIAL_ENCRYPTION_KEY: 'c'.repeat(48),
    COMMERCE_ENCRYPTION_KEY: 'e'.repeat(48),
    ...over,
  };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  return env;
};

const errors = (env: Record<string, string | undefined>) =>
  preflight(env)
    .filter((f) => f.level === 'error')
    .map((f) => f.message);

/**
 * This runs before `prisma migrate deploy`, which is the irreversible step.
 * Every case here is a way to alter a production schema by accident.
 */
describe('deploy preflight', () => {
  it('passes a correctly configured Supabase environment', () => {
    expect(errors(complete())).toEqual([]);
  });

  it('catches the ports being the wrong way round', () => {
    const found = errors(complete({ DATABASE_URL: direct, DIRECT_DATABASE_URL: pooled }));
    expect(found.join(' ')).toMatch(/pooled port/);
  });

  it('catches a missing direct URL, which fails prisma before it connects', () => {
    expect(errors(complete({ DIRECT_DATABASE_URL: undefined })).join(' ')).toMatch(
      /DIRECT_DATABASE_URL is not set/,
    );
  });

  it('catches the two URLs pointing at different databases', () => {
    const other = 'postgresql://postgres:pw@db.other.supabase.co:5432/postgres';
    expect(errors(complete({ DIRECT_DATABASE_URL: other })).join(' ')).toMatch(/different hosts/);
  });

  it('catches a localhost URL reaching a production deploy', () => {
    expect(
      errors(complete({ DATABASE_URL: 'postgresql://u:p@localhost:6543/postgres' })).join(' '),
    ).toMatch(/localhost/);
  });

  it('catches the encryption key being the signing secret', () => {
    const same = 'c'.repeat(48);
    expect(errors(complete({ JWT_SECRET: same, TWO_FACTOR_ENCRYPTION_KEY: same })).join(' ')).toMatch(
      /same value as JWT_SECRET/,
    );
  });

  it('reports every missing required variable, not just the first', () => {
    const found = errors(complete({ REDIS_URL: undefined, SENTRY_DSN: undefined }));
    expect(found).toContain('REDIS_URL is not set');
    expect(found).toContain('SENTRY_DSN is not set');
  });

  it('warns rather than fails when the pooler is bypassed deliberately', () => {
    const found = preflight(complete({ DATABASE_URL: direct }));
    expect(found.filter((f) => f.level === 'error')).toEqual([]);
    expect(found.some((f) => f.level === 'warning')).toBe(true);
  });

  it('inspects shape only, and connects to nothing', () => {
    expect(checkDatabaseUrls({ DATABASE_URL: pooled, DIRECT_DATABASE_URL: direct })).toEqual([]);
  });
});
