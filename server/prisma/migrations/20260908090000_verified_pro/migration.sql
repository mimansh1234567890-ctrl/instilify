-- Verified Pro: the sort index behind the referral loop's reward.
--
-- `UserBadge` remains the source of truth. This column exists because discovery
-- has to *order* by it, and Prisma cannot express an order over a filtered
-- relation count — without it the badge could be awarded and displayed but
-- never actually change where anybody appears in a search.
--
-- Additive and defaulted, so every existing profile keeps the ordering it has
-- today until the badge is earned. Nothing is reinterpreted.
ALTER TABLE "CreatorProfile" ADD COLUMN "verifiedPro" BOOLEAN NOT NULL DEFAULT false;

-- Discovery's default ordering becomes (verifiedPro, totalFollowers), so the
-- index has to lead with the same column or the sort falls back to a scan.
CREATE INDEX "CreatorProfile_verifiedPro_totalFollowers_idx"
  ON "CreatorProfile" ("verifiedPro" DESC, "totalFollowers" DESC);
