-- CreateEnum
CREATE TYPE "ConversionType" AS ENUM ('SALE', 'SIGNUP', 'DOWNLOAD', 'CUSTOM');

-- CreateTable
CREATE TABLE "TrackingLink" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "shortCode" TEXT NOT NULL,
    "destinationUrl" TEXT NOT NULL,
    "utmSource" TEXT NOT NULL DEFAULT 'instilify',
    "utmMedium" TEXT NOT NULL DEFAULT 'creator',
    "utmCampaign" TEXT NOT NULL DEFAULT '',
    "totalClicks" BIGINT NOT NULL DEFAULT 0,
    "uniqueClicks" BIGINT NOT NULL DEFAULT 0,
    "conversions" INTEGER NOT NULL DEFAULT 0,
    "conversionApiKey" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrackingLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkClick" (
    "id" TEXT NOT NULL,
    "trackingLinkId" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "userAgent" TEXT NOT NULL DEFAULT '',
    "referer" TEXT NOT NULL DEFAULT '',
    "country" TEXT NOT NULL DEFAULT '',
    "isUnique" BOOLEAN NOT NULL DEFAULT true,
    "clickedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkClick_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversion" (
    "id" TEXT NOT NULL,
    "trackingLinkId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "type" "ConversionType" NOT NULL DEFAULT 'CUSTOM',
    "revenuePaise" BIGINT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "attributedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Conversion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TrackingLink_shortCode_key" ON "TrackingLink"("shortCode");
CREATE UNIQUE INDEX "TrackingLink_campaignId_creatorId_key" ON "TrackingLink"("campaignId", "creatorId");
CREATE INDEX "TrackingLink_campaignId_idx" ON "TrackingLink"("campaignId");
CREATE INDEX "TrackingLink_creatorId_idx" ON "TrackingLink"("creatorId");
CREATE INDEX "TrackingLink_shortCode_idx" ON "TrackingLink"("shortCode");

-- CreateIndex
CREATE INDEX "LinkClick_trackingLinkId_clickedAt_idx" ON "LinkClick"("trackingLinkId", "clickedAt" DESC);
CREATE INDEX "LinkClick_trackingLinkId_ipHash_idx" ON "LinkClick"("trackingLinkId", "ipHash");

-- CreateIndex
CREATE UNIQUE INDEX "Conversion_trackingLinkId_externalId_key" ON "Conversion"("trackingLinkId", "externalId");
CREATE INDEX "Conversion_trackingLinkId_idx" ON "Conversion"("trackingLinkId");
CREATE INDEX "Conversion_attributedAt_idx" ON "Conversion"("attributedAt");

-- AddForeignKey
ALTER TABLE "TrackingLink" ADD CONSTRAINT "TrackingLink_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TrackingLink" ADD CONSTRAINT "TrackingLink_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LinkClick" ADD CONSTRAINT "LinkClick_trackingLinkId_fkey" FOREIGN KEY ("trackingLinkId") REFERENCES "TrackingLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Conversion" ADD CONSTRAINT "Conversion_trackingLinkId_fkey" FOREIGN KEY ("trackingLinkId") REFERENCES "TrackingLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
