/*
  Warnings:

  - You are about to drop the `CommercePendingRefund` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "CommercePendingRefund" DROP CONSTRAINT "CommercePendingRefund_shopId_fkey";

-- DropTable
DROP TABLE "CommercePendingRefund";

-- CreateTable
CREATE TABLE "CommerceRefund" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "orderExternalId" TEXT NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommerceRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CommerceRefund_shopId_orderExternalId_idx" ON "CommerceRefund"("shopId", "orderExternalId");

-- CreateIndex
CREATE INDEX "CommerceRefund_seenAt_idx" ON "CommerceRefund"("seenAt");

-- CreateIndex
CREATE UNIQUE INDEX "CommerceRefund_shopId_externalId_key" ON "CommerceRefund"("shopId", "externalId");

-- AddForeignKey
ALTER TABLE "CommerceRefund" ADD CONSTRAINT "CommerceRefund_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "CommerceShop"("id") ON DELETE CASCADE ON UPDATE CASCADE;
