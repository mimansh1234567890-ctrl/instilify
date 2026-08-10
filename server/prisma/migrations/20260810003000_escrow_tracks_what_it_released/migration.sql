-- Escrow gains a memory of what it has already paid out, an idempotency key
-- for funding, and a state for "row exists, brand has not paid yet".
--
-- Written by hand rather than generated. Prisma's own diff for an enum change
-- drops and recreates the column, which would erase every escrow's status.

ALTER TYPE "EscrowStatus" ADD VALUE IF NOT EXISTS 'PENDING_PAYMENT' BEFORE 'FUNDED';

ALTER TABLE "Escrow" ADD COLUMN IF NOT EXISTS "releasedAmount" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "Escrow" ADD COLUMN IF NOT EXISTS "fundingKey" TEXT;

-- Backfill: an escrow already marked RELEASED has, by definition, paid out its
-- whole creator share. Anything else is treated as having released nothing,
-- which is the safe direction — it under-states what went out, so the guard
-- refuses releases rather than allowing extra ones.
UPDATE "Escrow" SET "releasedAmount" = "creatorAmount" WHERE "status" = 'RELEASED';

CREATE UNIQUE INDEX IF NOT EXISTS "Escrow_fundingKey_key" ON "Escrow"("fundingKey");
