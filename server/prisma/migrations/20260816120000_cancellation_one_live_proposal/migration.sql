-- One live cancellation proposal per escrow.
--
-- Phase 0 wrote @@unique([escrowId, status]), which does constrain PROPOSED to
-- one row — but it also allows only one DECLINED row ever, so a second refused
-- proposal could never be recorded. The rule we actually want is "at most one
-- open proposal", which is a partial index and which Prisma's schema language
-- cannot express.
DROP INDEX IF EXISTS "DealCancellation_escrowId_status_key";

CREATE UNIQUE INDEX IF NOT EXISTS "DealCancellation_one_live_proposal"
  ON "DealCancellation" ("escrowId")
  WHERE "status" = 'PROPOSED';

CREATE INDEX IF NOT EXISTS "DealCancellation_escrowId_status_idx"
  ON "DealCancellation" ("escrowId", "status");
