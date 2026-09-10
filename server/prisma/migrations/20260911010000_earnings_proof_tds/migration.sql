-- `grossPaise` never held a gross figure.
--
-- It sums USER_AVAILABLE credits from release postings, and the platform fee,
-- the GST on it and the s.194-O deduction are all withheld at funding — so the
-- column has always held what actually reached the creator. Renaming it is a
-- correction, not a change: every existing row keeps its value and the value is
-- right under the new name.
ALTER TABLE "EarningsProof" RENAME COLUMN "grossPaise" TO "receivedPaise";

-- The deduction attributable to those receipts. Defaults to zero, which is the
-- honest answer for proofs issued before this was recorded: unknown, not
-- claimed. They can be revoked and reissued, which is what `revokedAt` is for.
ALTER TABLE "EarningsProof" ADD COLUMN "tdsWithheldPaise" BIGINT NOT NULL DEFAULT 0;
