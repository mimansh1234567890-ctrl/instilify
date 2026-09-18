/**
 * The single definition of what an email address is, for lookup and storage.
 *
 * Trimmed and lowercased. Deliberately nothing cleverer — stripping dots or
 * `+tags` would silently merge addresses that are genuinely different at some
 * providers.
 *
 * ── Why it lives here ───────────────────────────────────────────────────
 *
 * That sentence used to sit above a private copy in `auth.service.ts`, while
 * `magic-link.service.ts` kept a second one and `passkey.service.ts` inlined a
 * third. Being "the single definition" inside one file is not the same as being
 * the single definition, and two places that needed it had neither: the team
 * invite looked an address up exactly as it was typed, and `@IsEmail()`
 * validates an address without changing it — so inviting `Riya@Brand.com`
 * missed a row stored as `riya@brand.com` and told the inviter that somebody
 * with an account did not have one.
 *
 * The database's unique index is case-sensitive, which is why writes normalise
 * and reads match without case. Both halves matter, and both start here.
 */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * A Prisma filter that matches an address however it was typed.
 *
 * Normalised *and* case-insensitive: the first covers stored rows that were
 * written before normalisation existed, the second covers whitespace and case
 * in what the caller sent.
 */
export function emailMatches(email: string) {
  return { equals: normaliseEmail(email), mode: 'insensitive' as const };
}
