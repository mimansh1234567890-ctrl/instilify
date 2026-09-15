-- `CommissionAccrual` was the one financial table a delete could reach.
--
-- Every other record of money that moved is unreachable from any delete:
-- `Escrow`, `Transaction`, `Refund` and `Withdrawal` take Prisma's default
-- restrict, `TdsRecord` says `ON DELETE RESTRICT` outright. This table linked to
-- `Conversion` and `Campaign` with `ON DELETE CASCADE`, and `Conversion` links
-- to `PromoCode` and `TrackingLink` the same way — so a hard delete of a promo
-- code, tracking link or campaign would have taken RELEASED accruals with it.
-- Those are records of commission that actually reached a creator through an
-- escrow release.
--
-- No code path does this today: campaigns are soft-deleted with `deletedAt` and
-- nothing hard-deletes the other three. That is why this was latent rather than
-- a loss. It is closed before something adds the delete, not after.
--
-- The cascades above may stay. They stop here and raise, which is the answer
-- wanted: you do not delete the thing a payment hangs off.
ALTER TABLE "CommissionAccrual" DROP CONSTRAINT "CommissionAccrual_conversionId_fkey";
ALTER TABLE "CommissionAccrual" ADD CONSTRAINT "CommissionAccrual_conversionId_fkey"
  FOREIGN KEY ("conversionId") REFERENCES "Conversion"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CommissionAccrual" DROP CONSTRAINT "CommissionAccrual_campaignId_fkey";
ALTER TABLE "CommissionAccrual" ADD CONSTRAINT "CommissionAccrual_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- `escrowId` had no foreign key at all, so the escrow it names was guaranteed by
-- nothing — the same gap `TdsRecord.escrowId` had before
-- `20260907040000_tds_record_escrow_fk` gave it a constraint, and for the same
-- reason: it is the reference that explains where money went. Nullable, because
-- an accrual carries it only once it has been settled against a release.
ALTER TABLE "CommissionAccrual" ADD CONSTRAINT "CommissionAccrual_escrowId_fkey"
  FOREIGN KEY ("escrowId") REFERENCES "Escrow"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
