-- Align the column default with the schema.
--
-- The escrow-tracks-what-it-released migration changed schema.prisma's default
-- to PENDING_PAYMENT but never altered the column default, leaving drift. It
-- is dormant — fundEscrow always sets the status explicitly — but a row
-- inserted without one would default to FUNDED, i.e. "paid for" before any
-- money moved, which is the exact bug that change existed to prevent.
ALTER TABLE "Escrow" ALTER COLUMN "status" SET DEFAULT 'PENDING_PAYMENT';
