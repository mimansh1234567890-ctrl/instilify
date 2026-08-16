-- Phase 0: the verified work record.
--
-- Content / Publication / Licence / Outcome are the domain primitives that
-- capture what a deal actually produced. Everything else here is prepared
-- structure with no behaviour behind it yet.
--
-- ONE DESTRUCTIVE OPERATION, proven safe before running:
--   DROP TABLE "PortfolioItem" — 0 rows in development, and no reference
--   anywhere in server/src. The app's portfolio screen uses its own local mock
--   type of the same name, unrelated to this table. The portfolio becomes a
--   view over Content.featuredOnProfile, so a creator cannot claim work they
--   did not do.
--
-- Milestone.deliverableUrl is deliberately NOT dropped: submit() still writes
-- it and the mobile client still reads it. Superseding it is a Phase 2 change
-- that needs a client release, not a schema-only one.

-- CreateEnum
CREATE TYPE "ContentFormat" AS ENUM ('REEL', 'SHORT', 'POST', 'STORY', 'VIDEO', 'LIVE', 'BLOG', 'OTHER');

-- CreateEnum
CREATE TYPE "ProvenanceSource" AS ENUM ('CREATOR_REPORTED', 'BRAND_REPORTED', 'PLATFORM_API');

-- CreateEnum
CREATE TYPE "LicenceScope" AS ENUM ('ORGANIC', 'BOOST', 'WHITELIST', 'BUYOUT');

-- CreateEnum
CREATE TYPE "OutcomeWindow" AS ENUM ('DAY_7', 'DAY_30', 'MANUAL');

-- CreateEnum
CREATE TYPE "ScheduledTaskStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED', 'DEAD');

-- CreateEnum
CREATE TYPE "CancellationStatus" AS ENUM ('PROPOSED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "RepresentationScope" AS ENUM ('NEGOTIATE', 'ACCEPT_OFFERS', 'SUBMIT_WORK', 'VIEW_EARNINGS');

-- CreateEnum
CREATE TYPE "RepresentationStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED', 'EXPIRED');

-- AlterEnum
ALTER TYPE "EscrowStatus" ADD VALUE 'CANCELLED';

-- DropForeignKey
ALTER TABLE "PortfolioItem" DROP CONSTRAINT "PortfolioItem_campaignId_fkey";

-- DropForeignKey
ALTER TABLE "PortfolioItem" DROP CONSTRAINT "PortfolioItem_userId_fkey";

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "onBehalfOfId" TEXT;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "terms" JSONB;

-- DropTable
DROP TABLE "PortfolioItem";

-- CreateTable
CREATE TABLE "Content" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "approvedDeliverableId" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "format" "ContentFormat" NOT NULL DEFAULT 'OTHER',
    "platform" "ContentPlatform",
    "featuredOnProfile" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentPublication" (
    "id" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "platform" "ContentPlatform" NOT NULL,
    "url" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "verificationMethod" "ProvenanceSource" NOT NULL DEFAULT 'CREATOR_REPORTED',
    "verifiedAt" TIMESTAMP(3),
    "lastSeenLiveAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentPublication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentLicence" (
    "id" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "publicationId" TEXT,
    "scope" "LicenceScope" NOT NULL,
    "territory" TEXT NOT NULL DEFAULT 'IN',
    "durationDays" INTEGER,
    "startsAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "exclusivityDays" INTEGER,
    "exclusivityScope" TEXT NOT NULL DEFAULT '',
    "renewable" BOOLEAN NOT NULL DEFAULT false,
    "renewedFromId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentLicence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentOutcome" (
    "id" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "window" "OutcomeWindow" NOT NULL DEFAULT 'MANUAL',
    "source" "ProvenanceSource" NOT NULL,
    "views" BIGINT NOT NULL DEFAULT 0,
    "likes" BIGINT NOT NULL DEFAULT 0,
    "comments" BIGINT NOT NULL DEFAULT 0,
    "shares" BIGINT NOT NULL DEFAULT 0,
    "saves" BIGINT NOT NULL DEFAULT 0,
    "clicks" BIGINT NOT NULL DEFAULT 0,
    "reportedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentOutcome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduledTask" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "runAt" TIMESTAMP(3) NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" "ScheduledTaskStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "lastError" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ScheduledTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DealCancellation" (
    "id" TEXT NOT NULL,
    "escrowId" TEXT NOT NULL,
    "initiatedById" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL DEFAULT 'mutual',
    "proposedRefund" BIGINT NOT NULL DEFAULT 0,
    "proposedRelease" BIGINT NOT NULL DEFAULT 0,
    "acceptedById" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "status" "CancellationStatus" NOT NULL DEFAULT 'PROPOSED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealCancellation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Representation" (
    "id" TEXT NOT NULL,
    "principalId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "scope" "RepresentationScope"[] DEFAULT ARRAY[]::"RepresentationScope"[],
    "status" "RepresentationStatus" NOT NULL DEFAULT 'PENDING',
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "approvedByPrincipalAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Representation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EarningsProof" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "dealCount" INTEGER NOT NULL DEFAULT 0,
    "brandCount" INTEGER NOT NULL DEFAULT 0,
    "grossPaise" BIGINT NOT NULL DEFAULT 0,
    "signature" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "EarningsProof_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Content_approvedDeliverableId_key" ON "Content"("approvedDeliverableId");

-- CreateIndex
CREATE INDEX "Content_campaignId_idx" ON "Content"("campaignId");

-- CreateIndex
CREATE INDEX "Content_creatorId_idx" ON "Content"("creatorId");

-- CreateIndex
CREATE INDEX "Content_brandId_idx" ON "Content"("brandId");

-- CreateIndex
CREATE INDEX "Content_creatorId_featuredOnProfile_idx" ON "Content"("creatorId", "featuredOnProfile");

-- CreateIndex
CREATE INDEX "ContentPublication_contentId_idx" ON "ContentPublication"("contentId");

-- CreateIndex
CREATE INDEX "ContentPublication_platform_idx" ON "ContentPublication"("platform");

-- CreateIndex
CREATE UNIQUE INDEX "ContentPublication_contentId_url_key" ON "ContentPublication"("contentId", "url");

-- CreateIndex
CREATE UNIQUE INDEX "ContentLicence_renewedFromId_key" ON "ContentLicence"("renewedFromId");

-- CreateIndex
CREATE INDEX "ContentLicence_contentId_idx" ON "ContentLicence"("contentId");

-- CreateIndex
CREATE INDEX "ContentLicence_expiresAt_idx" ON "ContentLicence"("expiresAt");

-- CreateIndex
CREATE INDEX "ContentOutcome_contentId_idx" ON "ContentOutcome"("contentId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentOutcome_contentId_window_key" ON "ContentOutcome"("contentId", "window");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduledTask_idempotencyKey_key" ON "ScheduledTask"("idempotencyKey");

-- CreateIndex
CREATE INDEX "ScheduledTask_status_runAt_idx" ON "ScheduledTask"("status", "runAt");

-- CreateIndex
CREATE INDEX "DealCancellation_escrowId_idx" ON "DealCancellation"("escrowId");

-- CreateIndex
CREATE UNIQUE INDEX "DealCancellation_escrowId_status_key" ON "DealCancellation"("escrowId", "status");

-- CreateIndex
CREATE INDEX "Representation_agentId_status_idx" ON "Representation"("agentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Representation_principalId_agentId_key" ON "Representation"("principalId", "agentId");

-- CreateIndex
CREATE INDEX "EarningsProof_creatorId_idx" ON "EarningsProof"("creatorId");

-- CreateIndex
CREATE UNIQUE INDEX "EarningsProof_creatorId_periodStart_periodEnd_key" ON "EarningsProof"("creatorId", "periodStart", "periodEnd");

-- AddForeignKey
ALTER TABLE "Content" ADD CONSTRAINT "Content_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Content" ADD CONSTRAINT "Content_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Content" ADD CONSTRAINT "Content_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Content" ADD CONSTRAINT "Content_approvedDeliverableId_fkey" FOREIGN KEY ("approvedDeliverableId") REFERENCES "MilestoneDeliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Content" ADD CONSTRAINT "Content_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPublication" ADD CONSTRAINT "ContentPublication_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentLicence" ADD CONSTRAINT "ContentLicence_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentLicence" ADD CONSTRAINT "ContentLicence_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "ContentPublication"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentLicence" ADD CONSTRAINT "ContentLicence_renewedFromId_fkey" FOREIGN KEY ("renewedFromId") REFERENCES "ContentLicence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentOutcome" ADD CONSTRAINT "ContentOutcome_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentOutcome" ADD CONSTRAINT "ContentOutcome_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealCancellation" ADD CONSTRAINT "DealCancellation_escrowId_fkey" FOREIGN KEY ("escrowId") REFERENCES "Escrow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealCancellation" ADD CONSTRAINT "DealCancellation_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealCancellation" ADD CONSTRAINT "DealCancellation_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Representation" ADD CONSTRAINT "Representation_principalId_fkey" FOREIGN KEY ("principalId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Representation" ADD CONSTRAINT "Representation_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EarningsProof" ADD CONSTRAINT "EarningsProof_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

