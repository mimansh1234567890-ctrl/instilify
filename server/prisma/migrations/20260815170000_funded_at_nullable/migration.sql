-- fundedAt defaulted to now(), so a PENDING_PAYMENT escrow carried a funding
-- date equal to its creation date: unpaid money that reads as funded to anyone
-- sorting or reporting on the column. It is set by the funding webhook now.
ALTER TABLE "Escrow" ALTER COLUMN "fundedAt" DROP DEFAULT;
ALTER TABLE "Escrow" ALTER COLUMN "fundedAt" DROP NOT NULL;

-- Existing rows: clear the false date on anything never actually paid for.
-- Rows in any other status genuinely were funded, so their date stands.
UPDATE "Escrow" SET "fundedAt" = NULL WHERE "status" = 'PENDING_PAYMENT';
