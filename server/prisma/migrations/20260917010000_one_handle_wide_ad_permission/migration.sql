-- One handle-wide advertising permission per campaign, creator and platform.
--
-- `AdPermission` already carries @@unique([campaignId, creatorId, platform,
-- contentId]). That constraint does nothing for the handle-wide case, because
-- `contentId` is null there and Postgres treats NULLs as distinct — the schema
-- comment says so, and names `PartnershipsService.request` as "the real check".
--
-- The real check is a `findFirst` followed by a `create`, outside a
-- transaction: two requests sent at once both read no existing row and both
-- write one. That is the same shape `Dispute_one_open_per_escrow` was created
-- to close, and it matters more here than a duplicate row usually would.
-- `revoke` takes a single id, so a creator who withdraws permission withdraws
-- one row; a duplicate that was also granted keeps its authorization code and
-- stays live past the revocation.
--
-- Partial, on exactly the rows the existing constraint cannot see.

-- Any duplicates that predate the index, reduced to one row per tuple. A
-- GRANTED row is kept ahead of any other, because it reflects permission a
-- creator actually gave and deleting it would revoke something silently;
-- otherwise the most recent ask wins. No rows exist yet, so this is a no-op
-- here and correct anywhere it is not.
DELETE FROM "AdPermission" a
USING "AdPermission" b
WHERE a."contentId" IS NULL
  AND b."contentId" IS NULL
  AND a."campaignId" = b."campaignId"
  AND a."creatorId"  = b."creatorId"
  AND a."platform"   = b."platform"
  AND a."id" <> b."id"
  AND (
    (a."status" <> 'GRANTED' AND b."status" = 'GRANTED')
    OR (
      (a."status" = 'GRANTED') = (b."status" = 'GRANTED')
      AND (a."requestedAt", a."id") < (b."requestedAt", b."id")
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS "AdPermission_one_handle_wide_per_campaign"
  ON "AdPermission" ("campaignId", "creatorId", "platform")
  WHERE "contentId" IS NULL;
