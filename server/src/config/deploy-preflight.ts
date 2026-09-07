/**
 * Checks a production environment before a deploy touches the database.
 *
 * ── Why this is separate from env.validation ───────────────────────────
 *
 * That runs when the server boots, which is after `prisma migrate deploy` has
 * already run. The migration is the irreversible step: a deploy pointed at the
 * wrong database, or at the pooled port, will have altered schema before
 * anything validates the rest of the configuration.
 *
 * So these are the checks that have to happen *first*, and they are about
 * shape rather than reachability — nothing here connects to anything, which is
 * what lets it run in a pipeline before credentials are mounted.
 */

export type Finding = { level: 'error' | 'warning'; message: string };

const POOLED_PORT = '6543';
const DIRECT_PORT = '5432';

/**
 * Supabase serves the pooled connection on 6543 and the direct one on 5432.
 * Getting them the wrong way round is the mistake worth catching: migrations
 * through the pooler fail confusingly, and an application on the direct port
 * exhausts connections under load rather than at startup.
 */
export function checkDatabaseUrls(env: Record<string, string | undefined>): Finding[] {
  const findings: Finding[] = [];
  const app = env.DATABASE_URL;
  const direct = env.DIRECT_DATABASE_URL;

  if (!app) findings.push({ level: 'error', message: 'DATABASE_URL is not set' });
  if (!direct) {
    findings.push({
      level: 'error',
      message: 'DIRECT_DATABASE_URL is not set — prisma fails schema validation before connecting',
    });
  }
  if (!app || !direct) return findings;

  let appUrl: URL;
  let directUrl: URL;
  try {
    appUrl = new URL(app);
    directUrl = new URL(direct);
  } catch {
    findings.push({ level: 'error', message: 'A database URL is not parseable' });
    return findings;
  }

  const supabase = appUrl.hostname.includes('supabase');

  if (directUrl.port === POOLED_PORT) {
    findings.push({
      level: 'error',
      message:
        `DIRECT_DATABASE_URL points at the pooled port (${POOLED_PORT}). Migrations need a ` +
        `session that survives between statements; use ${DIRECT_PORT}.`,
    });
  }

  if (supabase && appUrl.port === DIRECT_PORT) {
    // Not an error: a small deployment may deliberately bypass the pooler.
    findings.push({
      level: 'warning',
      message:
        `DATABASE_URL uses the direct port (${DIRECT_PORT}) rather than the pooler (${POOLED_PORT}). ` +
        'That is only safe with few instances — connection exhaustion shows up under load, not at startup.',
    });
  }

  if (appUrl.host === directUrl.host && appUrl.port === directUrl.port && supabase) {
    findings.push({
      level: 'warning',
      message: 'DATABASE_URL and DIRECT_DATABASE_URL are identical — the pooler is not being used',
    });
  }

  if (appUrl.hostname !== directUrl.hostname) {
    findings.push({
      level: 'error',
      message:
        'DATABASE_URL and DIRECT_DATABASE_URL point at different hosts — one of them is the wrong database',
    });
  }

  for (const [name, url] of [['DATABASE_URL', appUrl], ['DIRECT_DATABASE_URL', directUrl]] as const) {
    if (/localhost|127\.0\.0\.1/.test(url.hostname)) {
      findings.push({ level: 'error', message: `${name} points at localhost` });
    }
    if (supabase && url.searchParams.get('sslmode') === 'disable') {
      findings.push({ level: 'error', message: `${name} disables SSL` });
    }
  }

  return findings;
}

/**
 * Tax registrations, warned about rather than required.
 *
 * A deployment without them runs correctly and withholds nothing, which is the
 * right behaviour for a company that has not registered yet — deducting TDS
 * without a TAN takes money from a creator that cannot be deposited anywhere.
 *
 * It is also, for an Indian marketplace paying Indian creators, a legal
 * obligation that someone has to notice is unmet. Silence would let a platform
 * run for a year and discover at assessment that it should have been deducting
 * from the first deal. So: a warning on every deploy, not an error blocking
 * one.
 */
export function checkTaxRegistrations(env: Record<string, string | undefined>): Finding[] {
  const findings: Finding[] = [];

  if (!env.PLATFORM_TAN?.trim()) {
    findings.push({
      level: 'warning',
      message:
        'PLATFORM_TAN is not set — no TDS will be deducted under s.194-O. Required of an e-commerce operator paying Indian creators.',
    });
  } else if (!env.TAX_ENCRYPTION_KEY?.trim()) {
    findings.push({
      level: 'error',
      message: 'PLATFORM_TAN is set but TAX_ENCRYPTION_KEY is not — creators cannot record a PAN, so every deduction falls to the 5% no-PAN rate',
    });
  }

  if (!env.PLATFORM_GSTIN?.trim()) {
    findings.push({
      level: 'warning',
      message: 'PLATFORM_GSTIN is not set — no GST will be charged on the platform commission',
    });
  } else if (!env.PLATFORM_STATE_CODE?.trim()) {
    findings.push({
      level: 'error',
      message: 'PLATFORM_GSTIN is set but PLATFORM_STATE_CODE is not — every rupee of GST would be filed as inter-state',
    });
  }

  return findings;
}

/**
 * The domain deal emails link to, warned about rather than required.
 *
 * `deal-link.ts` falls back to the production domain when this is unset, so a
 * deployment without it sends working links — for Instilify. Any other
 * deployment (staging, a fork, a rename) silently sends every recipient to
 * somebody else's site, and nothing anywhere would say so: not `.env.example`,
 * not `render.yaml`, not boot validation, because none of the three mentioned
 * it until now.
 *
 * A warning rather than an error, because the fallback works and refusing to
 * deploy over a correct default would be the wrong trade.
 */
export function checkAppLinkBase(env: Record<string, string | undefined>): Finding[] {
  if (env.APP_LINK_BASE?.trim()) return [];
  return [
    {
      level: 'warning',
      message:
        'APP_LINK_BASE is not set — every deal email will link to https://instilify.com, which is only correct for the production deployment.',
    },
  ];
}

/** The variables the server refuses to start without, checked before migrating. */
const REQUIRED = [
  'DATABASE_URL',
  'DIRECT_DATABASE_URL',
  'REDIS_URL',
  'JWT_SECRET',
  'TWO_FACTOR_ENCRYPTION_KEY',
  'SENTRY_DSN',
  'PUBLIC_URL',
  'CORS_ORIGIN',
  'CASHFREE_CLIENT_ID',
  'CASHFREE_CLIENT_SECRET',
  'METRICS_TOKEN',
  'SMTP_HOST',
  'SMTP_USER',
  'SMTP_PASS',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'SOCIAL_ENCRYPTION_KEY',
] as const;

export function preflight(env: Record<string, string | undefined>): Finding[] {
  const findings: Finding[] = [];

  for (const key of REQUIRED) {
    if (!env[key]?.trim()) findings.push({ level: 'error', message: `${key} is not set` });
  }

  findings.push(...checkDatabaseUrls(env));
  findings.push(...checkTaxRegistrations(env));
  findings.push(...checkAppLinkBase(env));

  /**
   * The one that cannot be recovered from.
   *
   * Two-factor secrets are encrypted under this and decryption fails closed.
   * Deploying with a different value than the database was written under locks
   * every enrolled user out, and nothing about the server's behaviour says so.
   */
  if (env.TWO_FACTOR_ENCRYPTION_KEY && env.TWO_FACTOR_ENCRYPTION_KEY === env.JWT_SECRET) {
    findings.push({
      level: 'error',
      message: 'TWO_FACTOR_ENCRYPTION_KEY is the same value as JWT_SECRET',
    });
  }

  /**
   * A warning, not an error: product seeding is a campaign type a deployment
   * may never use, and the server boots fine without it.
   *
   * Said out loud all the same. Without this an operator who does intend to
   * run seeding campaigns finds out from a brand who could not send a parcel,
   * which is the worst moment to learn it.
   */
  if (!env.SHIPPING_ENCRYPTION_KEY?.trim()) {
    findings.push({
      level: 'warning',
      message:
        'SHIPPING_ENCRYPTION_KEY is not set — product seeding will refuse to store addresses',
    });
  }

  return findings.filter(
    (f, i, all) => all.findIndex((o) => o.message === f.message) === i,
  );
}
