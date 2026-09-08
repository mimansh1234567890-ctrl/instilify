-- Rank the marketplace on an audience the creator cannot type in.
--
-- Discovery ordered by `CreatorProfile.totalFollowers`, which is in
-- `EDITABLE_CREATOR_FIELDS` — a self-declared number deciding who a brand sees
-- first. The platform has connected accounts and `AudienceSnapshot` rows
-- stamped PLATFORM_API the whole time; discovery simply never looked at them,
-- because the figure is two relations away and cannot be ordered on.
--
-- This is that figure, denormalised so it can be. `audienceOf` remains the
-- source of truth for display; `SocialSyncService` writes this after every sync
-- and whenever an account leaves CONNECTED.
--
-- Additive and defaulted. Every existing profile starts at 0, which is the
-- honest position for a creator who has connected nothing, and the backfill
-- below corrects the ones that have.
ALTER TABLE "CreatorProfile" ADD COLUMN "verifiedFollowers" INTEGER NOT NULL DEFAULT 0;

-- Backfill from the newest provider-written snapshot on each connected account.
-- DISTINCT ON picks that row per account; the outer sum rolls them up per
-- creator. Self-reported and manually written snapshots are excluded by
-- `source = 'PLATFORM_API'` for the same reason `audienceOf` excludes them:
-- a snapshot the platform did not write is not evidence.
UPDATE "CreatorProfile" p
SET "verifiedFollowers" = COALESCE(agg.total, 0)
FROM (
  SELECT a."userId", SUM(newest.followers)::int AS total
  FROM "CreatorSocialAccount" a
  JOIN LATERAL (
    SELECT s.followers
    FROM "AudienceSnapshot" s
    WHERE s."socialAccountId" = a.id AND s.source = 'PLATFORM_API'
    ORDER BY s."fetchedAt" DESC
    LIMIT 1
  ) newest ON TRUE
  WHERE a.status = 'CONNECTED'
  GROUP BY a."userId"
) agg
WHERE p."userId" = agg."userId";

-- Discovery's ordering becomes (verifiedPro, verifiedFollowers), so the index
-- leads with the same columns.
CREATE INDEX "CreatorProfile_verifiedPro_verifiedFollowers_idx"
  ON "CreatorProfile" ("verifiedPro" DESC, "verifiedFollowers" DESC);
