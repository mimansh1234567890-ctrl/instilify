-- DropIndex
DROP INDEX "Conversion_shopId_idx";

-- CreateTable
CREATE TABLE "CommercePendingRefund" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "refundedMinor" BIGINT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommercePendingRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CommercePendingRefund_firstSeenAt_idx" ON "CommercePendingRefund"("firstSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "CommercePendingRefund_shopId_externalId_key" ON "CommercePendingRefund"("shopId", "externalId");

-- AddForeignKey
ALTER TABLE "CommercePendingRefund" ADD CONSTRAINT "CommercePendingRefund_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "CommerceShop"("id") ON DELETE CASCADE ON UPDATE CASCADE;
