-- CreateEnum
CREATE TYPE "AdPermissionPlatform" AS ENUM ('INSTAGRAM', 'FACEBOOK', 'TIKTOK');

-- CreateEnum
CREATE TYPE "AdPermissionStatus" AS ENUM ('REQUESTED', 'GRANTED', 'DECLINED', 'EXPIRED', 'REVOKED');

-- CreateTable
CREATE TABLE "AdPermission" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "platform" "AdPermissionPlatform" NOT NULL,
    "status" "AdPermissionStatus" NOT NULL DEFAULT 'REQUESTED',
    "contentId" TEXT,
    "message" TEXT NOT NULL DEFAULT '',
    "authorizationCodeEnc" TEXT,
    "durationDays" INTEGER NOT NULL DEFAULT 30,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grantedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "declinedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdPermission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdPermission_creatorId_status_idx" ON "AdPermission"("creatorId", "status");

-- CreateIndex
CREATE INDEX "AdPermission_brandId_status_idx" ON "AdPermission"("brandId", "status");

-- CreateIndex
CREATE INDEX "AdPermission_status_expiresAt_idx" ON "AdPermission"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AdPermission_campaignId_creatorId_platform_contentId_key" ON "AdPermission"("campaignId", "creatorId", "platform", "contentId");

-- AddForeignKey
ALTER TABLE "AdPermission" ADD CONSTRAINT "AdPermission_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdPermission" ADD CONSTRAINT "AdPermission_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdPermission" ADD CONSTRAINT "AdPermission_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdPermission" ADD CONSTRAINT "AdPermission_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE SET NULL ON UPDATE CASCADE;
