import { AdPermissionPlatform, AdPermissionStatus } from '@prisma/client';

/**
 * Letting a brand advertise as a creator.
 *
 * ── What the feature is ────────────────────────────────────────────────
 *
 * Meta calls it a Partnership Ad, TikTok calls it Spark Ads. The brand runs
 * paid media from the creator's own handle instead of its own, so the ad
 * carries the creator's name and their audience's trust. It is the format
 * performance marketers ask for first, and Instilify had nothing for it.
 *
 * ── What this file decides, and what it refuses to pretend ─────────────
 *
 * On both platforms the creator generates a code inside their own account and
 * hands it over. Instilify asks for it, carries it, puts an end date on it,
 * and records that the creator agreed. It does not mint the code and cannot
 * check one: that needs Meta app review and TikTok's marketing API, and
 * neither exists here.
 *
 * So GRANTED means *the creator said so*. Every function below is written so
 * that no status can be read as a verification nobody performed — and so that
 * revocation, which this platform genuinely cannot enforce, never claims to.
 */

/** Longest term a creator can be asked to agree to in one grant. */
export const MAX_DURATION_DAYS = 365;

/** Shortest that is worth the paperwork on either platform. */
export const MIN_DURATION_DAYS = 1;

export type Refusal = { ok: false; reason: string };
export type Allowed = { ok: true };
export type Verdict = Allowed | Refusal;

/**
 * Whether a permission may be asked for at all.
 *
 * TikTok's Spark Ads authorisation is issued against **one post**. There is no
 * account-wide form of it, so a request without a piece of content is one the
 * creator could not fulfil even if they wanted to — refusing it here is kinder
 * than letting a brand wait for an answer that cannot come.
 *
 * Meta does support a handle-wide grant, so a null content id is allowed
 * there.
 */
export function mayRequest(
  platform: AdPermissionPlatform,
  contentId: string | null,
  durationDays: number,
): Verdict {
  if (platform === AdPermissionPlatform.TIKTOK && !contentId) {
    return {
      ok: false,
      reason:
        'TikTok Spark Ads authorisation is issued for one post at a time. Pick the post you want to run as an ad.',
    };
  }

  if (!Number.isInteger(durationDays)) {
    return { ok: false, reason: 'A term must be a whole number of days.' };
  }
  if (durationDays < MIN_DURATION_DAYS || durationDays > MAX_DURATION_DAYS) {
    return {
      ok: false,
      reason: `A term must be between ${MIN_DURATION_DAYS} and ${MAX_DURATION_DAYS} days.`,
    };
  }

  return { ok: true };
}

/**
 * Whether the creator may still answer.
 *
 * Only a REQUESTED permission is open. Everything else has an answer already,
 * and re-answering would either re-grant something that was revoked or
 * silently extend something that expired — both of which are a creator's
 * decision being overwritten rather than made.
 */
export function mayDecide(status: AdPermissionStatus): Verdict {
  if (status === AdPermissionStatus.REQUESTED) return { ok: true };
  return {
    ok: false,
    reason:
      status === AdPermissionStatus.REVOKED
        ? 'You withdrew this. The brand has to ask again.'
        : `This request is already ${status.toLowerCase()}.`,
  };
}

/**
 * When a grant made now runs out.
 *
 * Computed once at the moment of granting and stored, so editing the campaign
 * term later cannot move an end date somebody already agreed to.
 */
export function expiryFor(grantedAt: Date, durationDays: number): Date {
  const end = new Date(grantedAt.getTime());
  end.setUTCDate(end.getUTCDate() + durationDays);
  return end;
}

/**
 * The status a row should be showing, given the time.
 *
 * Expiry is derived here and swept by a job rather than trusted from the
 * column alone: a permission whose `expiresAt` passed an hour ago is expired
 * whether or not anything has written the row yet, and a brand reading
 * GRANTED off a stale row would believe it still had permission it does not.
 */
export function effectiveStatus(
  status: AdPermissionStatus,
  expiresAt: Date | null,
  now: Date,
): AdPermissionStatus {
  if (status !== AdPermissionStatus.GRANTED) return status;
  if (expiresAt && expiresAt.getTime() <= now.getTime()) return AdPermissionStatus.EXPIRED;
  return status;
}

/** Whether the brand may currently use the code. */
export function isLive(status: AdPermissionStatus, expiresAt: Date | null, now: Date): boolean {
  return effectiveStatus(status, expiresAt, now) === AdPermissionStatus.GRANTED;
}

/**
 * What a creator is told when they revoke.
 *
 * This is the sentence the whole feature turns on. Instilify records the
 * revocation; it cannot reach into Meta Business Manager or TikTok Ads Manager
 * and pull the code back, because the code was issued by the creator's own
 * account and only that account can withdraw it. A product that greys out a
 * row and says nothing has told the creator they are protected when they are
 * not.
 *
 * The platform-specific instruction is included because "go and revoke it
 * yourself" without saying where is the same failure one step later.
 */
export function revocationNotice(platform: AdPermissionPlatform): string {
  const where =
    platform === AdPermissionPlatform.TIKTOK
      ? 'TikTok, under Creator Tools → Spark Ads, by deleting the authorisation for this post'
      : 'Meta Business Suite, under Partnerships → Ad permissions, by removing this brand';

  return (
    'We have recorded that you withdrew this, and the brand has been told. ' +
    'We cannot cancel the code for you — it was issued by your own account, so only you can. ' +
    `Withdraw it in ${where}. Until you do, the brand can keep running ads under your handle.`
  );
}

/**
 * Whether a brand may read the code back.
 *
 * The code is a credential: it lets somebody spend money in a creator's name.
 * Only the brand it was granted to may read it, only while the grant is live,
 * and the creator never sees it again after handing it over — they already
 * have it on the platform that issued it, and returning it here would put a
 * second copy somewhere it does not need to be.
 */
export function mayReadCode(
  viewerId: string,
  brandId: string,
  status: AdPermissionStatus,
  expiresAt: Date | null,
  now: Date,
): boolean {
  if (viewerId !== brandId) return false;
  return isLive(status, expiresAt, now);
}
