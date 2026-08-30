/**
 * What is known about a creator's audience, and where each number came from.
 *
 * Discovery has had both figures available for a while and told them apart
 * nowhere. The card printed `CreatorProfile.totalFollowers` — a number the
 * creator types into a form — under the word FOLLOWERS, next to a tick that
 * means "confirmed an email address at sign-up", while the snapshot carrying
 * real provenance was fetched two lines above and ignored.
 *
 * The two are kept separate here so no caller has to decide what to trust, and
 * so a self-reported figure cannot be read as a verified one by accident. A
 * verified figure exists only when a connected account has actually reported
 * one; there is no fallback that quietly borrows the other number.
 */

export type AudienceAccount = {
  platform: string;
  lastSyncedAt?: Date | string | null;
  snapshots?: Array<{ followers?: number | null; source?: string | null; fetchedAt?: Date | string | null }>;
};

export type Audience = {
  /** Summed from the newest snapshot of each connected account. Null when none has one. */
  verifiedFollowers: number | null;
  /** What the creator entered. Never presented as verified. */
  selfReportedFollowers: number;
  connectedAccounts: number;
  /** The freshest sync across those accounts, so staleness can be judged. */
  lastSyncedAt: Date | null;
  /** What a reader should be told the headline number is. */
  basis: 'platform' | 'self-reported' | 'none';
};

/** Only a snapshot the provider produced counts as verified. */
const PROVIDER_SOURCE = 'PLATFORM_API';

export function audienceOf(input: {
  totalFollowers?: number | null;
  accounts?: AudienceAccount[] | null;
}): Audience {
  const selfReported = Math.max(0, Math.trunc(input.totalFollowers ?? 0));
  const accounts = input.accounts ?? [];

  let verified: number | null = null;
  let synced: Date | null = null;

  for (const account of accounts) {
    const newest = account.snapshots?.[0];
    // A snapshot written by anything other than the provider is not evidence.
    if (!newest || newest.source !== PROVIDER_SOURCE) continue;
    const followers = newest.followers;
    if (typeof followers !== 'number' || !Number.isFinite(followers) || followers < 0) continue;

    verified = (verified ?? 0) + Math.trunc(followers);

    const at = account.lastSyncedAt ?? newest.fetchedAt;
    if (at) {
      const d = at instanceof Date ? at : new Date(at);
      if (!Number.isNaN(d.getTime()) && (!synced || d > synced)) synced = d;
    }
  }

  return {
    verifiedFollowers: verified,
    selfReportedFollowers: selfReported,
    connectedAccounts: accounts.length,
    lastSyncedAt: synced,
    basis: verified !== null ? 'platform' : selfReported > 0 ? 'self-reported' : 'none',
  };
}
