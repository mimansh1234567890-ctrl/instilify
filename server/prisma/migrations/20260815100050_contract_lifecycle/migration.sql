-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "declineReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "termsHash" TEXT,
ADD COLUMN     "viewedByBrandAt" TIMESTAMP(3),
ADD COLUMN     "viewedByCreatorAt" TIMESTAMP(3);
