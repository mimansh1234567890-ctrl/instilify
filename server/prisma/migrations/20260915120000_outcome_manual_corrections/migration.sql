-- A manual figure may be corrected. It could not be.
--
-- `@@unique([publicationId, window])` was documented as excluding MANUAL — "a
-- creator may correct a manual figure by adding another" — and excluded
-- nothing. MANUAL is an `OutcomeWindow` like any other and the index covered
-- it. `window` is optional on the outcome DTO and defaults to MANUAL, so the
-- first un-windowed figure recorded against a post made every later one fail,
-- and the duplicate handler answered "add a manual one instead", which is
-- precisely what had just been refused.
--
-- The rule actually wanted is "at most one *scheduled* snapshot per window",
-- which is a partial index and which Prisma's schema language cannot express —
-- the same shape as `DealCancellation_one_live_proposal`.
--
-- Nothing is lost by widening a constraint: every row that satisfied the old
-- index satisfies this one.
DROP INDEX IF EXISTS "ContentOutcome_publicationId_window_key";

CREATE UNIQUE INDEX IF NOT EXISTS "ContentOutcome_one_scheduled_per_window"
  ON "ContentOutcome" ("publicationId", "window")
  WHERE "window" <> 'MANUAL';

-- The pair is still the lookup, so it keeps a plain index now that the unique
-- one no longer covers every row.
CREATE INDEX IF NOT EXISTS "ContentOutcome_publicationId_window_idx"
  ON "ContentOutcome" ("publicationId", "window");
