-- The platform's cut was a module constant (PLATFORM_FEE_PERCENT = 5). Making it
-- configurable means an escrow can no longer be explained by reading the code,
-- so the rate that priced it is recorded on the row.
--
-- DEFAULT 500 is the rate every existing escrow was actually funded at, so the
-- backfill is exact rather than an approximation: no row is repriced, and
-- `platformFee` -- which is what cancellation and refund maths read -- is not
-- touched at all.
ALTER TABLE "Escrow" ADD COLUMN "feeBps" INTEGER NOT NULL DEFAULT 500;
