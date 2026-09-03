-- CreateEnum
CREATE TYPE "CampaignType" AS ENUM ('FIXED_FEE', 'AFFILIATE', 'PRODUCT_SEEDING');

-- CreateEnum
CREATE TYPE "PromoCodeStatus" AS ENUM ('ACTIVE', 'PAUSED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('PENDING', 'CONFIRMED', 'RELEASED', 'CLAWED_BACK');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('REQUESTED', 'ADDRESS_PROVIDED', 'SHIPPED', 'DELIVERED', 'CONFIRMED', 'RETURNED', 'LOST');

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "type" "CampaignType" NOT NULL DEFAULT 'FIXED_FEE';

-- AlterTable
ALTER TABLE "Conversion" ADD COLUMN     "promoCodeId" TEXT,
ALTER COLUMN "trackingLinkId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "AffiliateTerms" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "commissionBps" INTEGER NOT NULL,
    "attributionWindowDays" INTEGER NOT NULL DEFAULT 30,
    "holdDays" INTEGER NOT NULL DEFAULT 14,
    "minPayoutMinor" BIGINT NOT NULL DEFAULT 0,
    "fundedPoolMinor" BIGINT NOT NULL DEFAULT 0,
    "accruedMinor" BIGINT NOT NULL DEFAULT 0,
    "releasedMinor" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AffiliateTerms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AffiliateOverride" (
    "id" TEXT NOT NULL,
    "termsId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "commissionBps" INTEGER NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AffiliateOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromoCode" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "discountBps" INTEGER,
    "discountMinor" BIGINT,
    "status" "PromoCodeStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3),
    "maxRedemptions" INTEGER,
    "redemptionCount" INTEGER NOT NULL DEFAULT 0,
    "revenueMinor" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromoCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionAccrual" (
    "id" TEXT NOT NULL,
    "conversionId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "saleRevenueMinor" BIGINT NOT NULL,
    "commissionBps" INTEGER NOT NULL,
    "commissionMinor" BIGINT NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'PENDING',
    "payableAt" TIMESTAMP(3),
    "clawedBackAt" TIMESTAMP(3),
    "clawedBackReason" TEXT,
    "releasedAt" TIMESTAMP(3),
    "escrowId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommissionAccrual_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShippingAddress" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nameEnc" TEXT NOT NULL,
    "line1Enc" TEXT NOT NULL,
    "line2Enc" TEXT NOT NULL DEFAULT '',
    "cityEnc" TEXT NOT NULL,
    "postalCodeEnc" TEXT NOT NULL,
    "phoneEnc" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'IN',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShippingAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shipment" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "addressSnapshotEnc" TEXT NOT NULL DEFAULT '',
    "productName" TEXT NOT NULL,
    "productDescription" TEXT NOT NULL DEFAULT '',
    "declaredValueMinor" BIGINT NOT NULL DEFAULT 0,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "carrier" TEXT NOT NULL DEFAULT '',
    "trackingNumber" TEXT NOT NULL DEFAULT '',
    "trackingUrl" TEXT NOT NULL DEFAULT '',
    "status" "ShipmentStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "shippedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AffiliateTerms_campaignId_key" ON "AffiliateTerms"("campaignId");

-- CreateIndex
CREATE INDEX "AffiliateTerms_campaignId_idx" ON "AffiliateTerms"("campaignId");

-- CreateIndex
CREATE INDEX "AffiliateOverride_creatorId_idx" ON "AffiliateOverride"("creatorId");

-- CreateIndex
CREATE UNIQUE INDEX "AffiliateOverride_termsId_creatorId_key" ON "AffiliateOverride"("termsId", "creatorId");

-- CreateIndex
CREATE UNIQUE INDEX "PromoCode_code_key" ON "PromoCode"("code");

-- CreateIndex
CREATE INDEX "PromoCode_campaignId_creatorId_idx" ON "PromoCode"("campaignId", "creatorId");

-- CreateIndex
CREATE INDEX "PromoCode_code_idx" ON "PromoCode"("code");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionAccrual_conversionId_key" ON "CommissionAccrual"("conversionId");

-- CreateIndex
CREATE INDEX "CommissionAccrual_creatorId_status_idx" ON "CommissionAccrual"("creatorId", "status");

-- CreateIndex
CREATE INDEX "CommissionAccrual_campaignId_status_idx" ON "CommissionAccrual"("campaignId", "status");

-- CreateIndex
CREATE INDEX "CommissionAccrual_status_payableAt_idx" ON "CommissionAccrual"("status", "payableAt");

-- CreateIndex
CREATE INDEX "ShippingAddress_userId_deletedAt_idx" ON "ShippingAddress"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "Shipment_campaignId_status_idx" ON "Shipment"("campaignId", "status");

-- CreateIndex
CREATE INDEX "Shipment_creatorId_status_idx" ON "Shipment"("creatorId", "status");

-- CreateIndex
CREATE INDEX "Conversion_promoCodeId_idx" ON "Conversion"("promoCodeId");

-- CreateIndex
CREATE UNIQUE INDEX "Conversion_promoCodeId_externalId_key" ON "Conversion"("promoCodeId", "externalId");

-- AddForeignKey
ALTER TABLE "Conversion" ADD CONSTRAINT "Conversion_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffiliateTerms" ADD CONSTRAINT "AffiliateTerms_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffiliateOverride" ADD CONSTRAINT "AffiliateOverride_termsId_fkey" FOREIGN KEY ("termsId") REFERENCES "AffiliateTerms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffiliateOverride" ADD CONSTRAINT "AffiliateOverride_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoCode" ADD CONSTRAINT "PromoCode_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoCode" ADD CONSTRAINT "PromoCode_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionAccrual" ADD CONSTRAINT "CommissionAccrual_conversionId_fkey" FOREIGN KEY ("conversionId") REFERENCES "Conversion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionAccrual" ADD CONSTRAINT "CommissionAccrual_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionAccrual" ADD CONSTRAINT "CommissionAccrual_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShippingAddress" ADD CONSTRAINT "ShippingAddress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

