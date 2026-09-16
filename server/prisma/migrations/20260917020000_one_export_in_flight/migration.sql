-- One data export in flight per account, enforced by the database.
--
-- `DataExportService.request` refuses a second export while one is pending or
-- processing, and then caps how many an account may ask for in a day. Both are
-- reads followed by a create, outside any transaction, so neither survives two
-- requests arriving together: both see nothing in flight, both count the same
-- number for today, and both write.
--
-- The rate limiter does not cover it. It allows 120 requests a minute, which is
-- 120 simultaneous exports against a limit an operator set to five — and an
-- export is not a cheap row, it reads an account's tables and builds a file.
--
-- One index closes both races. A second create while one is in flight now
-- fails, which also means no two creates can pass the daily count together.

-- Duplicates that predate the index, reduced to one per account. A row already
-- being processed is kept ahead of a queued one, and the earliest ask
-- otherwise. These are queued jobs rather than records of anything that
-- happened, so removing the redundant ones loses nothing.
DELETE FROM "DataExport" a
USING "DataExport" b
WHERE a."status" IN ('pending', 'processing')
  AND b."status" IN ('pending', 'processing')
  AND a."userId" = b."userId"
  AND a."id" <> b."id"
  AND (
    (a."status" <> 'processing' AND b."status" = 'processing')
    OR (
      (a."status" = 'processing') = (b."status" = 'processing')
      AND (a."requestedAt", a."id") > (b."requestedAt", b."id")
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS "DataExport_one_in_flight_per_user"
  ON "DataExport" ("userId")
  WHERE "status" IN ('pending', 'processing');
