-- CreateTable
CREATE TABLE "PrivacyPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "discoverable" BOOLEAN NOT NULL DEFAULT true,
    "showAudienceSize" BOOLEAN NOT NULL DEFAULT true,
    "showRates" BOOLEAN NOT NULL DEFAULT true,
    "allowDirectMessages" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivacyPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PrivacyPreference_userId_key" ON "PrivacyPreference"("userId");

-- AddForeignKey
ALTER TABLE "PrivacyPreference" ADD CONSTRAINT "PrivacyPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

