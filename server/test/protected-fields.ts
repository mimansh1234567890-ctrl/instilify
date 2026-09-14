/**
 * Fields that must never cross the API boundary, and the assertion that says so.
 *
 * ── What this guards, and what it deliberately does not ────────────────
 *
 * The claim is narrow on purpose: **a secret or credential must not appear in a
 * response payload.** It is not a data-minimisation rule. `amount`, `status`,
 * `email` on your own record and a transaction id are all legitimate; whether a
 * *particular* caller should see a *particular* business field is an
 * authorization question, and `docs/AUTHORIZATION_PRIVACY_MATRIX.md` answers
 * that separately.
 *
 * It also says nothing about what the backend may *load*. `auth.service.ts` has
 * to read `passwordHash` to verify a password. Loading it is correct; returning
 * it is not. The boundary is the response, not the query.
 *
 * ── Why two rules rather than one list ─────────────────────────────────
 *
 * A hand-maintained list rots: somebody adds `webhookSecretEnc` in six months
 * and nobody updates this file. So there are two rules, and the second one
 * scales on its own:
 *
 *   1. an exact-name registry of the credentials that exist today;
 *   2. **any key ending in `Enc`** — this codebase's own convention for
 *      "ciphertext at rest". Every such column in the schema today is genuinely
 *      encrypted (`panEnc`, `secretEnc`, `accessTokenEnc`, the six
 *      `ShippingAddress` fields, `addressSnapshotEnc`, `authorizationCodeEnc`),
 *      and ciphertext is never something a client has a use for.
 *
 * ── Exact names, because substrings lie ────────────────────────────────
 *
 * Matching is on the whole key, never a substring. `hashtags` contains "hash",
 * `tokensUsed` contains "token", `tokenExpiresAt` contains "token", and
 * `secretaryName` would contain "secret". None of them is a credential, and a
 * guard that cried wolf on them would be switched off within a week.
 */

/**
 * The credentials in the schema today, by exact field name.
 *
 * Derived by reading every field in `schema.prisma`, not assumed. Each entry
 * says what it is, because a name alone does not justify a rule.
 */
export const PROTECTED_FIELDS: readonly string[] = [
  'passwordHash', //         User — bcrypt hash
  'secretEnc', //            TwoFactor — the TOTP seed
  'backupCodeHashes', //     TwoFactor — recovery codes
  'accessTokenEnc', //       CreatorSocialAccount — OAuth access token
  'refreshTokenEnc', //      CreatorSocialAccount — OAuth refresh token
  'tokenHash', //            MagicLink, RefreshToken — sign-in and session tokens
  'conversionApiKey', //     TrackingLink — authenticates a money-bearing postback
  'panEnc', //               TaxProfile — a national identifier
  'authorizationCodeEnc', // AdPermission — a partnership credential
];

/**
 * Names that look dangerous and are not. Listed explicitly so a future reader
 * does not "helpfully" add one and start failing honest responses.
 *
 * - `hashtags` — campaign tags.
 * - `tokensUsed` — an LLM usage count.
 * - `tokenExpiresAt` — a timestamp; the token itself is `accessTokenEnc`.
 * - `credentialId` — a WebAuthn credential id, a public identifier by design.
 * - `signature` on `EarningsProof` — the whole point is that a stranger can
 *   verify it. Withholding it would break the feature.
 * - `termsHash`, `brandSignature`, `creatorSignature` — contract integrity and
 *   who-signed records, meant to be shown.
 * - `ipHash` — `SHA-256(IP + daily salt)`, irreversible and used for click
 *   dedup. Not a credential; it should still not be published, which is an
 *   authorization question rather than this one.
 */
export const DELIBERATELY_NOT_PROTECTED: readonly string[] = [
  'hashtags',
  'tokensUsed',
  'tokenExpiresAt',
  'credentialId',
  'signature',
  'termsHash',
  'brandSignature',
  'creatorSignature',
  'ipHash',
];

const EXACT = new Set(PROTECTED_FIELDS);

/** Ciphertext-at-rest convention: `panEnc`, `line1Enc`, anything `…Enc`. */
function isCiphertextKey(key: string): boolean {
  return /Enc$/.test(key);
}

export function isProtectedKey(key: string): boolean {
  return EXACT.has(key) || isCiphertextKey(key);
}

/**
 * Every protected key in a payload, with the path it was found at.
 *
 * Recursive through objects and arrays, so `user.socialAccounts[0].accessTokenEnc`
 * is caught and reported at exactly that path — a failure saying "secret found"
 * and nothing else is a failure nobody can act on.
 *
 * Cycles are tracked because a serialised payload can carry one and a guard
 * that hangs is worse than no guard.
 */
export function findProtectedFields(payload: unknown, path = '$'): string[] {
  const found: string[] = [];
  const seen = new WeakSet<object>();

  const walk = (node: unknown, here: string) => {
    if (node === null || typeof node !== 'object') return;
    if (seen.has(node as object)) return;
    seen.add(node as object);

    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${here}[${i}]`));
      return;
    }

    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const at = `${here}.${key}`;
      // A protected key counts even when its value is null: the shape is the
      // leak. A field that is null today is populated tomorrow.
      if (isProtectedKey(key)) found.push(at);
      walk(value, at);
    }
  };

  walk(payload, path);
  return found;
}

/**
 * Fails with the exact paths, so the fix is obvious from the failure alone.
 *
 * `label` names the boundary — "GET /users/me" — because the path inside the
 * payload does not say which endpoint produced it.
 */
export function assertNoProtectedFields(payload: unknown, label: string): void {
  const found = findProtectedFields(payload);
  if (found.length > 0) {
    throw new Error(
      `${label} exposed protected field(s) across the API boundary:\n` +
        found.map((p) => `  ${p}`).join('\n') +
        `\n\nSee test/protected-fields.ts. If the field is genuinely safe to ` +
        `publish, add it to DELIBERATELY_NOT_PROTECTED with a reason — do not ` +
        `widen the matcher.`,
    );
  }
}
