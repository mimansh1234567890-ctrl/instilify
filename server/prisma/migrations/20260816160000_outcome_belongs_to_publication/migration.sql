-- An outcome measures a post, not a content item.
--
-- Phase 0 hung ContentOutcome off Content alone, which could not express the
-- thing Phase 0 itself made possible: one content item published to Instagram,
-- YouTube Shorts and TikTok is three posts with three audiences and three sets
-- of numbers. "42,000 views" against a content id could not say which — and
-- @@unique([contentId, window]) actively PREVENTED recording both, because the
-- second platform's DAY_7 collided with the first's.
--
-- It is also required by the clock: the outcome window anchors on publishedAt,
-- which is per-publication, so two posts made a week apart have different T+7
-- dates.
--
-- BACKFILL SAFETY: every existing row was checked before this ran. All of them
-- belong to content with exactly one publication, so the anchor is unambiguous
-- and no row is guessed at. Any row that could not be anchored would be an
-- outcome with no post behind it, which is not a measurement of anything — the
-- NOT NULL below would fail loudly rather than inventing a link.

ALTER TABLE "ContentOutcome" ADD COLUMN "publicationId" TEXT;

UPDATE "ContentOutcome" o
SET "publicationId" = (
  SELECT p.id FROM "ContentPublication" p
  WHERE p."contentId" = o."contentId"
  ORDER BY p."publishedAt" ASC
  LIMIT 1
);

-- Anything still null had no publication at all. Such a row cannot be a
-- measurement of a post, so it is removed rather than carried forward.
DELETE FROM "ContentOutcome" WHERE "publicationId" IS NULL;

ALTER TABLE "ContentOutcome" ALTER COLUMN "publicationId" SET NOT NULL;

ALTER TABLE "ContentOutcome"
  ADD CONSTRAINT "ContentOutcome_publicationId_fkey"
  FOREIGN KEY ("publicationId") REFERENCES "ContentPublication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX IF EXISTS "ContentOutcome_contentId_window_key";
CREATE UNIQUE INDEX "ContentOutcome_publicationId_window_key"
  ON "ContentOutcome" ("publicationId", "window");
CREATE INDEX "ContentOutcome_publicationId_idx" ON "ContentOutcome" ("publicationId");
