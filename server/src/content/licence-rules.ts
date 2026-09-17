import { LicenceScope } from '@prisma/client';

/**
 * Which usage rights may be taken without an end date.
 *
 * `durationDays` is nullable and null has always meant perpetual. For a buyout
 * that is the point — the brand has bought the asset outright and there is no
 * clock to run. For an organic licence it is defensible too: the post lives on
 * the creator's own feed, the creator can take it down, and nothing about the
 * brand's rights lets them put it anywhere else.
 *
 * `BOOST` and `WHITELIST` are a different thing wearing the same shape. Those
 * are paid media: the brand runs advertising *as* the creator, from their handle
 * or against their post, inside an ad account the creator does not see. A
 * perpetual grant there is a creator whose face sells something for years after
 * the deal ended, with no date at which it stops and nothing they can take down.
 *
 * Acquiring that by leaving a field blank is the part worth refusing. This does
 * not ban perpetual paid rights — a brand that genuinely negotiated them can
 * still write `BUYOUT`, which says so in the record and reads as what it is.
 * What it stops is the same right arriving as an omission.
 *
 * Refused rather than defaulted. A silent thirty-day fallback protects the
 * creator and leaves the brand believing they hold something they do not, and a
 * disagreement about advertising rights surfaces long after both have forgotten
 * which of them chose the number.
 */
const MAY_BE_PERPETUAL: ReadonlySet<LicenceScope> = new Set([
  LicenceScope.ORGANIC,
  LicenceScope.BUYOUT,
]);

export function mayBePerpetual(scope: LicenceScope): boolean {
  return MAY_BE_PERPETUAL.has(scope);
}

export type TermVerdict = { ok: true } | { ok: false; reason: string };

/**
 * Whether a scope and a term go together.
 *
 * `durationDays` absent means perpetual, which is the case this exists for. A
 * term of zero or less is refused for every scope, because a licence that
 * expires before it begins is not a licence.
 */
export function licenceTerm(scope: LicenceScope, durationDays?: number | null): TermVerdict {
  if (durationDays != null && durationDays <= 0) {
    return { ok: false, reason: 'A licence term must be at least a day' };
  }

  if (durationDays == null && !mayBePerpetual(scope)) {
    return {
      ok: false,
      reason:
        scope === LicenceScope.WHITELIST
          ? 'Whitelisting runs ads from the creator’s own handle, so it needs an end date. Set a term in days, or record a BUYOUT if the rights really were bought outright.'
          : 'Boosting a post is paid media, so it needs an end date. Set a term in days, or record a BUYOUT if the rights really were bought outright.',
    };
  }

  return { ok: true };
}
