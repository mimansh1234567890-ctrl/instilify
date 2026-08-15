-- Platform ledger accounts have userId NULL, and Postgres allows any number of
-- NULLs in a UNIQUE index -- so @@unique([type, userId, currency]) never
-- constrained them at all. Two concurrent funding webhooks could each create a
-- PLATFORM_CASH row; money credited to one is invisible to a payout reading the
-- balance of the other, and a withdrawal is refused for insufficient funds while
-- the ledger still reconciles to zero globally.

-- The dev database already contained two USER_AVAILABLE rows with a NULL userId
-- -- a user account belonging to no user, which should never exist. Both were
-- empty. The guard is the point: this deletes only rows that hold no entries, so
-- it can never remove an account with money behind it. Anything with entries
-- fails the index creation below instead, loudly, for a human to resolve.
DELETE FROM "LedgerAccount" a
WHERE a."userId" IS NULL
  AND a."type" = 'USER_AVAILABLE'
  AND NOT EXISTS (SELECT 1 FROM "LedgerEntry" e WHERE e."accountId" = a.id);

-- A partial index is the correct form: it applies exactly to the rows the
-- original constraint could not reach.
CREATE UNIQUE INDEX IF NOT EXISTS "LedgerAccount_platform_unique"
  ON "LedgerAccount" ("type", "currency")
  WHERE "userId" IS NULL;
