-- AlterTable
ALTER TABLE "Shipment" ADD COLUMN     "lostAt" TIMESTAMP(3),
ADD COLUMN     "lostReportedById" TEXT,
ADD COLUMN     "resolutionNotes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "returnedAt" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_lostReportedById_fkey" FOREIGN KEY ("lostReportedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
