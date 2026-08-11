-- CreateEnum
CREATE TYPE "DeliverableStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REVISION_REQUESTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ApplicationStatus" ADD VALUE 'VIEWED';
ALTER TYPE "ApplicationStatus" ADD VALUE 'NEGOTIATING';

-- AlterEnum
ALTER TYPE "OfferStatus" ADD VALUE 'EXPIRED';

-- AlterTable
ALTER TABLE "MilestoneDeliverable" ADD COLUMN     "reviewComments" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "status" "DeliverableStatus" NOT NULL DEFAULT 'SUBMITTED';

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "expiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "MilestoneDeliverable_reviewedById_idx" ON "MilestoneDeliverable"("reviewedById");

-- AddForeignKey
ALTER TABLE "MilestoneDeliverable" ADD CONSTRAINT "MilestoneDeliverable_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
