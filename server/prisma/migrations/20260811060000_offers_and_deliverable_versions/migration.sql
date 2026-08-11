-- Negotiation becomes a first-class object, and deliverables keep their history.
--
-- Price was a dead end: a creator named proposedRate, a brand could only accept
-- or reject, so every real negotiation happened in chat where it bound nothing
-- and never reached the contract or the escrow. The agreed number and the
-- funded number were unrelated. Offers are rows with an author and a status, and
-- the accepted one writes CampaignApplication.agreedAmount, which is what the
-- escrow funds from.
--
-- Milestone.deliverableUrl was a single column, so a resubmission destroyed
-- what came before — the revision counter survived and the evidence did not.

CREATE TYPE "OfferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'COUNTERED', 'WITHDRAWN');

ALTER TABLE "CampaignApplication" ADD COLUMN "agreedAmount" BIGINT;

CREATE TABLE "Offer" (
  "id"              TEXT NOT NULL,
  "applicationId"   TEXT NOT NULL,
  "proposedById"    TEXT NOT NULL,
  "amount"          BIGINT NOT NULL,
  "deliverables"    TEXT NOT NULL DEFAULT '',
  "message"         TEXT NOT NULL DEFAULT '',
  "deadline"        TIMESTAMP(3),
  "revisionLimit"   INTEGER,
  "usageRights"     TEXT NOT NULL DEFAULT '',
  "exclusivityDays" INTEGER,
  "status"          "OfferStatus" NOT NULL DEFAULT 'PENDING',
  "respondedAt"     TIMESTAMP(3),
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Offer_applicationId_idx" ON "Offer"("applicationId");
CREATE INDEX "Offer_proposedById_idx" ON "Offer"("proposedById");
CREATE INDEX "Offer_applicationId_status_idx" ON "Offer"("applicationId", "status");

ALTER TABLE "Offer" ADD CONSTRAINT "Offer_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "CampaignApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_proposedById_fkey"
  FOREIGN KEY ("proposedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MilestoneDeliverable" (
  "id"            TEXT NOT NULL,
  "milestoneId"   TEXT NOT NULL,
  "version"       INTEGER NOT NULL,
  "url"           TEXT NOT NULL,
  "note"          TEXT NOT NULL DEFAULT '',
  "submittedById" TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MilestoneDeliverable_pkey" PRIMARY KEY ("id")
);

-- One row per version per milestone: two submissions cannot claim v1.
CREATE UNIQUE INDEX "MilestoneDeliverable_milestoneId_version_key"
  ON "MilestoneDeliverable"("milestoneId", "version");
CREATE INDEX "MilestoneDeliverable_milestoneId_idx" ON "MilestoneDeliverable"("milestoneId");
CREATE INDEX "MilestoneDeliverable_submittedById_idx" ON "MilestoneDeliverable"("submittedById");

ALTER TABLE "MilestoneDeliverable" ADD CONSTRAINT "MilestoneDeliverable_milestoneId_fkey"
  FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MilestoneDeliverable" ADD CONSTRAINT "MilestoneDeliverable_submittedById_fkey"
  FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Carry across whatever the single column currently holds, as version 1, so no
-- existing evidence is lost by this change.
INSERT INTO "MilestoneDeliverable" ("id", "milestoneId", "version", "url", "submittedById", "createdAt")
SELECT gen_random_uuid()::text, m."id", 1, m."deliverableUrl", COALESCE(m."creatorId", c."brandId"), COALESCE(m."submittedAt", m."createdAt")
FROM "Milestone" m
JOIN "Campaign" c ON c."id" = m."campaignId"
WHERE m."deliverableUrl" IS NOT NULL AND m."deliverableUrl" <> '';
