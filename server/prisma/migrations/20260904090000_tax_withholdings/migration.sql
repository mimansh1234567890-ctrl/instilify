-- Tax withholdings: TDS under s.194-O and GST on the platform commission.
--
-- Both are liabilities rather than revenue, so they get their own ledger
-- accounts. The escrow columns are snapshots taken at funding, beside the
-- existing feeBps, so a rate change prices new deals and leaves running ones
-- exactly as they were.

-- AlterEnum: two liability accounts.
--
-- Postgres 12+ permits ADD VALUE inside a transaction provided the new label is
-- not *used* in the same transaction. Nothing below writes one, so this is safe
-- under `prisma migrate deploy`.
ALTER TYPE "LedgerAccountType" ADD VALUE IF NOT EXISTS 'TDS_PAYABLE';
ALTER TYPE "LedgerAccountType" ADD VALUE IF NOT EXISTS 'GST_PAYABLE';

-- CreateEnum: TaxEntityType
CREATE TYPE "TaxEntityType" AS ENUM ('INDIVIDUAL', 'HUF', 'COMPANY', 'PARTNERSHIP', 'LLP', 'TRUST');

-- AlterTable: Escrow gains the two withholdings it did not have.
--
-- All four default to 0, so every escrow funded before this migration keeps
-- creatorAmount + platformFee = amount and stays consistent with the invariant
-- in its widened form. Historic deals are not reinterpreted.
ALTER TABLE "Escrow" ADD COLUMN "gstOnFee" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "Escrow" ADD COLUMN "gstBps" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Escrow" ADD COLUMN "tdsAmount" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "Escrow" ADD COLUMN "tdsBps" INTEGER NOT NULL DEFAULT 0;

-- CreateTable: TaxProfile
CREATE TABLE "TaxProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "panEnc" TEXT,
    "panLast4" TEXT,
    "panVerified" BOOLEAN NOT NULL DEFAULT false,
    "gstin" TEXT,
    "legalName" TEXT,
    "entityType" "TaxEntityType" NOT NULL DEFAULT 'INDIVIDUAL',
    "stateCode" TEXT,
    "taxResidency" TEXT NOT NULL DEFAULT 'IN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable: TdsRecord
CREATE TABLE "TdsRecord" (
    "id" TEXT NOT NULL,
    "deducteeId" TEXT NOT NULL,
    "escrowId" TEXT NOT NULL,
    "panLast4" TEXT,
    "section" TEXT NOT NULL DEFAULT '194O',
    "grossAmount" BIGINT NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "tdsAmount" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "financialYear" TEXT NOT NULL,
    "quarter" TEXT NOT NULL,
    "depositedAt" TIMESTAMP(3),
    "challanNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TdsRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TaxProfile_userId_key" ON "TaxProfile"("userId");
CREATE INDEX "TaxProfile_gstin_idx" ON "TaxProfile"("gstin");

-- CreateIndex: one deduction per escrow. This is what makes the write
-- idempotent -- a replayed release cannot deduct the same creator twice.
CREATE UNIQUE INDEX "TdsRecord_escrowId_key" ON "TdsRecord"("escrowId");
CREATE INDEX "TdsRecord_deducteeId_idx" ON "TdsRecord"("deducteeId");
CREATE INDEX "TdsRecord_financialYear_quarter_idx" ON "TdsRecord"("financialYear", "quarter");
CREATE INDEX "TdsRecord_depositedAt_idx" ON "TdsRecord"("depositedAt");

-- AddForeignKey
ALTER TABLE "TaxProfile" ADD CONSTRAINT "TaxProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TdsRecord" ADD CONSTRAINT "TdsRecord_deducteeId_fkey" FOREIGN KEY ("deducteeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
