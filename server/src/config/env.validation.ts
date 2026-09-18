/**
 * Environment validation, run once at boot.
 *
 * Two jobs, and the second is the important one:
 *
 *   1. Fail immediately on a missing or malformed variable, rather than at the
 *      first request that happens to need it. A server that starts and then
 *      500s on login is worse than one that refuses to start.
 *
 *   2. Refuse development defaults in production. Every fallback in this
 *      codebase is chosen for developer convenience — a localhost database, a
 *      permissive CORS origin, an unauthenticated metrics endpoint. Silently
 *      carrying those into production is how a staging convenience becomes a
 *      live hole, so in production the conveniences are errors.
 *
 * Kept as a plain function instead of a schema library: the rules that matter
 * here are conditional on NODE_ENV, which is awkward to express declaratively
 * and easy to read as code.
 */

export type Env = Record<string, string | undefined>;

/** Basis points, so the rate never passes through a float. */
export const DEFAULT_PLATFORM_FEE_BPS = 500;

/** Refuses a rate that is almost certainly a typo rather than a decision. */
export const MAX_PLATFORM_FEE_BPS = 3_000;

const DEV_PLACEHOLDERS = [
  'changeme',
  'secret',
  'devsecret',
  'testsecret',
  'placeholder',
  'example',
  'instilifydev2026',
];

/**
 * Separators are stripped before matching.
 *
 * The list used to hold `change_me` and `changeme` as separate entries, and
 * the one placeholder this repository actually ships —
 * `change-me-in-production-...` in `server/.env.example` — matched neither.
 * It is 50 characters, so the length check passed it too: copying the example
 * file and setting NODE_ENV=production booted the server with a signing key
 * published in the repository.
 *
 * Matching on the stem alone means a new spelling of the same placeholder
 * cannot reopen the hole. `env-example-secrets.spec.ts` reads the real
 * `.env.example` and asserts every value in it is still rejected, so the guard
 * cannot drift from the file it is guarding against.
 */
function looksLikeDevSecret(value: string): boolean {
  const v = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return DEV_PLACEHOLDERS.some((p) => v.includes(p));
}

export function validateEnv(config: Env): Env {
  const env = config.NODE_ENV ?? 'development';
  const isProd = env === 'production';
  const errors: string[] = [];

  const require = (key: string) => {
    if (!config[key]?.trim()) errors.push(`${key} is required`);
  };

  // Needed in every environment — the app cannot function without them.
  require('DATABASE_URL');
  require('JWT_SECRET');

  const jwtSecret = config.JWT_SECRET ?? '';
  if (jwtSecret && jwtSecret.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters');
  }

  if (isProd) {
    // A weak or placeholder signing key in production means anyone who can
    // guess it can mint a token for any account.
    if (jwtSecret && looksLikeDevSecret(jwtSecret)) {
      errors.push('JWT_SECRET looks like a development placeholder');
    }

    // Money cannot move without these, and a server that starts without them
    // presents a working checkout that fails at the last step.
    require('CASHFREE_CLIENT_ID');
    require('CASHFREE_CLIENT_SECRET');

    // Metrics describe request volumes and route names. The controller already
    // fails closed without a token; this makes it a boot error rather than a
    // surprise at scrape time.
    require('METRICS_TOKEN');

    // CORS must be explicit in production. The default allows localhost
    // origins, which is meaningless there and hides a misconfiguration.
    if (!config.CORS_ORIGIN?.trim()) {
      errors.push('CORS_ORIGIN must be set explicitly in production');
    } else if (/localhost|127\.0\.0\.1/.test(config.CORS_ORIGIN)) {
      errors.push('CORS_ORIGIN contains a localhost origin in production');
    }

    if (config.DATABASE_URL && /localhost|127\.0\.0\.1/.test(config.DATABASE_URL)) {
      errors.push('DATABASE_URL points at localhost in production');
    }

    // Password reset is unusable without mail, and the failure is silent —
    // the OTP is generated and never delivered.
    require('SMTP_HOST');
    require('SMTP_USER');
    require('SMTP_PASS');

    /**
     * Uploads must go somewhere that outlives the container.
     *
     * Without these the app writes deliverables to container disk, where they
     * survive exactly until the next deploy. `StorageModule` refuses to build
     * in production for the same reason, but that happens during module
     * initialisation — reporting it here puts it in the same list as every
     * other missing variable, so an operator fixes them in one pass instead of
     * discovering this one after the others are done.
     */
    /**
     * Two-factor secrets are encrypted with this, and it must live outside the
     * database it protects -- otherwise one dump yields both the ciphertext and
     * the key, and the second factor is decorative.
     *
     * Required in production and absent by default in development, so a
     * developer never accidentally enrols against a key that ships in the repo.
     *
     * Key rotation: there is none, and pretending otherwise would be worse than
     * saying so. Records carry a `v1:` prefix so a future scheme can be told
     * apart, but nothing re-encrypts existing rows. Changing this value makes
     * every enrolled secret undecryptable, and because decryption fails closed
     * those users cannot complete login until an operator clears their 2FA
     * enrolment. Treat it as permanent for the life of the data.
     */
    require('TWO_FACTOR_ENCRYPTION_KEY');
    const twoFactorKey = config.TWO_FACTOR_ENCRYPTION_KEY ?? '';
    if (twoFactorKey && twoFactorKey.length < 32) {
      // The value is hashed to a 256-bit key, so a short input silently becomes
      // a weak one -- the length has to be enforced here rather than assumed.
      errors.push('TWO_FACTOR_ENCRYPTION_KEY must be at least 32 characters');
    }
    if (twoFactorKey && looksLikeDevSecret(twoFactorKey)) {
      // Same reasoning as JWT_SECRET: a key an operator pasted from an example
      // is a key an attacker already has.
      errors.push('TWO_FACTOR_ENCRYPTION_KEY looks like a development placeholder');
    }
    if (twoFactorKey && twoFactorKey === jwtSecret) {
      // Reusing the signing secret means one leak compromises both the session
      // layer and the factor meant to survive it.
      errors.push('TWO_FACTOR_ENCRYPTION_KEY must not be the same value as JWT_SECRET');
    }

    /**
     * Social platform OAuth tokens — encrypted at rest under a separate key.
     *
     * A database leak must not also yield the keys to every creator's YouTube,
     * Instagram, and TikTok accounts. A separate key from 2FA means a
     * compromise of one secret class does not cascade to the other.
     */
    require('SOCIAL_ENCRYPTION_KEY');
    const socialKey = config.SOCIAL_ENCRYPTION_KEY ?? '';
    if (socialKey && socialKey.length < 32) {
      errors.push('SOCIAL_ENCRYPTION_KEY must be at least 32 characters');
    }
    if (socialKey && looksLikeDevSecret(socialKey)) {
      errors.push('SOCIAL_ENCRYPTION_KEY looks like a development placeholder');
    }
    if (socialKey && (socialKey === jwtSecret || socialKey === twoFactorKey)) {
      errors.push('SOCIAL_ENCRYPTION_KEY must not be the same value as JWT_SECRET or TWO_FACTOR_ENCRYPTION_KEY');
    }

    /**
     * A store's webhook signing key, under its own key again.
     *
     * The same reasoning as the two above: this one decides whether an order
     * claiming to come from a merchant really did, so a leak of it is a leak of
     * the ability to mint commissions. It must not share a value with anything
     * that protects a different class of secret.
     */
    require('COMMERCE_ENCRYPTION_KEY');
    const commerceKey = config.COMMERCE_ENCRYPTION_KEY ?? '';
    if (commerceKey && commerceKey.length < 32) {
      errors.push('COMMERCE_ENCRYPTION_KEY must be at least 32 characters');
    }
    if (commerceKey && looksLikeDevSecret(commerceKey)) {
      errors.push('COMMERCE_ENCRYPTION_KEY looks like a development placeholder');
    }
    if (commerceKey && [jwtSecret, twoFactorKey, socialKey].includes(commerceKey)) {
      errors.push('COMMERCE_ENCRYPTION_KEY must not repeat another secret');
    }

    /**
     * Shipping addresses are encrypted under their own key — when seeding is
     * used at all.
     *
     * Not required at boot, unlike the other two. Product seeding is a
     * campaign type a deployment may never touch, and `ShippingService`
     * refuses to store an address without this rather than writing one in the
     * clear — so an unset key turns the feature off rather than degrading it.
     * `deploy-preflight` warns, so an operator who wanted seeding is told at
     * deploy time rather than by a brand.
     *
     * If it is set, it has to be as good as the others, and its own: a leak of
     * the social key must not also yield every creator's home address.
     */
    const shippingKey = config.SHIPPING_ENCRYPTION_KEY ?? '';
    if (shippingKey) {
      if (shippingKey.length < 32) {
        errors.push('SHIPPING_ENCRYPTION_KEY must be at least 32 characters');
      }
      if (looksLikeDevSecret(shippingKey)) {
        errors.push('SHIPPING_ENCRYPTION_KEY looks like a development placeholder');
      }
      if (shippingKey === jwtSecret || shippingKey === twoFactorKey || shippingKey === socialKey) {
        errors.push('SHIPPING_ENCRYPTION_KEY must not repeat another key');
      }
    }


    /**
     * Redis is not a cache here.
     *
     * It holds pending-auth tickets, step-up proofs, password-reset OTPs and
     * the per-account login lockout. The fallback is a localhost address, so a
     * production server without this starts cleanly and then fails in the worst
     * way available: sign-ins that need a second factor cannot complete, and
     * the lockout that caps credential stuffing silently stops counting.
     */
    require('REDIS_URL');
    if (config.REDIS_URL && /localhost|127\.0\.0\.1/.test(config.REDIS_URL)) {
      errors.push('REDIS_URL points at localhost in production');
    }

    /**
     * The origin that signed receipt and earnings-proof links are built from.
     *
     * Defaults to localhost, and those links are the ones a creator hands to a
     * landlord or a lender. Without this the feature does not fail — it
     * produces confident, signed, permanently broken URLs.
     */
    require('PUBLIC_URL');
    if (config.PUBLIC_URL && /localhost|127\.0\.0\.1/.test(config.PUBLIC_URL)) {
      errors.push('PUBLIC_URL points at localhost in production');
    }
    if (config.PUBLIC_URL && !/^https:\/\//.test(config.PUBLIC_URL)) {
      // These URLs carry a signature and are shared outside the product.
      errors.push('PUBLIC_URL must be https in production');
    }

    /**
     * Somewhere for exceptions to go.
     *
     * The reporter falls back to the console when this is unset, which is fine
     * on a laptop and useless on a server: container logs are rotated away and
     * nobody is watching them, so a production error is reported into a place
     * that cannot alert anyone. The failure is silent by construction — the
     * server keeps serving, and the first sign of a problem is a user
     * complaining.
     */
    require('SENTRY_DSN');
    if (config.SENTRY_DSN && !/^https:\/\//.test(config.SENTRY_DSN)) {
      errors.push('SENTRY_DSN must be an https DSN');
    }

    require('S3_BUCKET');
    require('S3_ACCESS_KEY_ID');
    require('S3_SECRET_ACCESS_KEY');

    if (config.S3_ENDPOINT && /localhost|127\.0\.0\.1/.test(config.S3_ENDPOINT)) {
      // A production build pointed at a developer's MinIO would appear to work
      // and then lose every file the moment that laptop closed.
      errors.push('S3_ENDPOINT points at localhost in production');
    }
  }

  /**
   * The platform's cut, in basis points, validated at boot rather than at the
   * first funding.
   *
   * It is optional and falls back to the 500 that was hardcoded before, so an
   * existing deployment keeps its economics without an operator touching
   * anything. What it must never do is start with a malformed value: a typo
   * here misprices every deal funded until somebody notices, and the escrows
   * created in between keep the wrong rate forever because the rate is
   * snapshotted onto the row.
   */
  if (config.PLATFORM_FEE_BPS !== undefined && config.PLATFORM_FEE_BPS !== '') {
    const raw = config.PLATFORM_FEE_BPS;
    if (!/^\d+$/.test(raw)) {
      errors.push(`PLATFORM_FEE_BPS must be a whole number of basis points, got "${raw}"`);
    } else if (Number(raw) > MAX_PLATFORM_FEE_BPS) {
      // A cap, not a preference. Fat-fingering 5000 for 500 would take half of
      // every deal, and the escrow rows would carry it permanently.
      errors.push(
        `PLATFORM_FEE_BPS is ${raw} (${Number(raw) / 100}%), above the ${
          MAX_PLATFORM_FEE_BPS / 100
        }% maximum`,
      );
    }
  }

  /**
   * Tax registrations, and the rule that they come as a set.
   *
   * Both taxes are **off** when unset, which is the correct default rather
   * than a lenient one: deducting TDS without a TAN, or charging GST without a
   * GSTIN, takes money from a creator that cannot be deposited anywhere or
   * credited to anyone. So a deployment that has not registered yet behaves
   * exactly as the platform did before withholding existed.
   *
   * What is rejected is the half-configured state. A GSTIN with no state code
   * cannot decide CGST+SGST against IGST, and would quietly file every rupee
   * of it as inter-state.
   */
  /**
   * Where a deal email's button points.
   *
   * The **site**, not the API: `PUBLIC_URL` is where the server answers, and a
   * tap has to land on the domain the app claims in its associated-domains and
   * intent filters or it opens a web page that does not exist.
   *
   * `deal-link.ts` degrades to the production domain when this is unset, which
   * is the right failure — an email must never ship a link to a machine nobody
   * can reach — but degrading silently is how it went unnoticed that nothing
   * set it anywhere: not here, not `.env.example`, not `render.yaml`. Validated
   * when present rather than required, because the fallback is a working
   * domain and refusing to boot over it would be worse than the link it
   * replaces. `checkTaxRegistrations`' neighbour in `deploy-preflight.ts`
   * warns on every deploy so the omission stops being invisible.
   */
  const appLink = config.APP_LINK_BASE?.trim();
  if (appLink && !/^https?:\/\//.test(appLink)) {
    errors.push(`APP_LINK_BASE must be an absolute http(s) URL, got "${appLink}"`);
  }
  if (env === 'production' && appLink) {
    if (!/^https:\/\//.test(appLink)) {
      errors.push('APP_LINK_BASE must be https in production');
    } else if (/localhost|127\.0\.0\.1/.test(appLink)) {
      errors.push('APP_LINK_BASE points at localhost in production');
    }
  }

  const gstin = config.PLATFORM_GSTIN?.trim();
  const stateCode = config.PLATFORM_STATE_CODE?.trim();
  if (gstin && !stateCode) {
    errors.push('PLATFORM_STATE_CODE is required when PLATFORM_GSTIN is set — it decides CGST+SGST against IGST');
  }
  if (stateCode && !/^\d{2}$/.test(stateCode)) {
    errors.push(`PLATFORM_STATE_CODE must be the two-digit GST state code, got "${stateCode}"`);
  }
  if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/.test(gstin)) {
    errors.push(`PLATFORM_GSTIN is not a valid GSTIN: "${gstin}"`);
  }
  if (gstin && stateCode && !gstin.startsWith(stateCode)) {
    // The first two digits of a GSTIN *are* the state code. A mismatch means
    // one of the two is wrong, and there is no way to tell which from here.
    errors.push('PLATFORM_GSTIN does not begin with PLATFORM_STATE_CODE — one of the two is wrong');
  }

  const tan = config.PLATFORM_TAN?.trim();
  if (tan && !/^[A-Z]{4}[0-9]{5}[A-Z]$/.test(tan)) {
    errors.push(`PLATFORM_TAN is not a valid TAN: "${tan}"`);
  }
  /**
   * A TAN means PANs will be stored, and a PAN is a national identifier.
   *
   * Required alongside the TAN rather than in production generally, because
   * the key only has anything to protect once deductions are being made. Its
   * own key, not a shared one: a leak of the session secret must not also
   * yield every creator's PAN.
   */
  if (tan) {
    const taxKey = config.TAX_ENCRYPTION_KEY?.trim() ?? '';
    if (!taxKey) {
      errors.push('TAX_ENCRYPTION_KEY is required when PLATFORM_TAN is set — PANs are encrypted at rest');
    } else if (taxKey.length < 32) {
      errors.push('TAX_ENCRYPTION_KEY must be at least 32 characters');
    } else if (taxKey === jwtSecret) {
      errors.push('TAX_ENCRYPTION_KEY must not be the same value as JWT_SECRET');
    }
  }

  if (errors.length) {
    throw new Error(
      `Invalid environment for NODE_ENV=${env}:\n` +
        errors.map((e) => `  - ${e}`).join('\n') +
        `\nRefusing to start. See docs/ENVIRONMENTS.md.`,
    );
  }

  return config;
}
