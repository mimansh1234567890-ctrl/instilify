-- TdsRecord.escrowId becomes a real reference.
--
-- The column was created in `20260904090000_tax_withholdings` with a unique
-- index and no foreign key, while `deducteeId` beside it had one. So the row
-- that explains a deduction to the department pointed at a deal nothing
-- guaranteed still existed.
--
-- ON DELETE RESTRICT, matching the deductee: a deduction that has been reported
-- must not be allowed to lose the escrow that explains it. Nothing in the
-- application deletes an escrow, so this constrains a mistake rather than a
-- workflow.
--
-- Non-destructive and additive only. It can fail on a database that already
-- holds a TdsRecord pointing at a deleted escrow; there are none, because the
-- table was created three days ago and nothing deletes escrows.
ALTER TABLE "TdsRecord"
  ADD CONSTRAINT "TdsRecord_escrowId_fkey"
  FOREIGN KEY ("escrowId") REFERENCES "Escrow"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
