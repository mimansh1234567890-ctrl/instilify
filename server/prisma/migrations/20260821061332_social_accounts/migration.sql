-- CreateEnum: SocialAccountStatus
CREATE TYPE "SocialAccountStatus" AS ENUM ('CONNECTED', 'TOKEN_EXPIRED', 'DISCONNECTED', 'REVOKED');

-- CreateTable: CreatorSocialAccount
CREATE TABLE "CreatorSocialAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" "ContentPlatform" NOT NULL,
    "externalId" TEXT NOT NULL,
    "username" TEXT NOT NULL DEFAULT '',
    "avatarUrl" TEXT,
    "accessTokenEnc" TEXT,
    "refreshTokenEnc" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "status" "SocialAccountStatus" NOT NULL DEFAULT 'CONNECTED',
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSyncedAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreatorSocialAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable: AudienceSnapshot
CREATE TABLE "AudienceSnapshot" (
    "id" TEXT NOT NULL,
    "socialAccountId" TEXT NOT NULL,
    "followers" INTEGER NOT NULL DEFAULT 0,
    "following" INTEGER NOT NULL DEFAULT 0,
    "mediaCount" INTEGER NOT NULL DEFAULT 0,
    "totalViews" BIGINT NOT NULL DEFAULT 0,
    "source" "ProvenanceSource" NOT NULL DEFAULT 'PLATFORM_API',
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AudienceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreatorSocialAccount_userId_idx" ON "CreatorSocialAccount"("userId");

-- CreateIndex: one account per platform per creator
CREATE UNIQUE INDEX "CreatorSocialAccount_userId_platform_key" ON "CreatorSocialAccount"("userId", "platform");

-- CreateIndex: same external account cannot be claimed by two users
CREATE UNIQUE INDEX "CreatorSocialAccount_platform_externalId_key" ON "CreatorSocialAccount"("platform", "externalId");

-- CreateIndex
CREATE INDEX "AudienceSnapshot_socialAccountId_fetchedAt_idx" ON "AudienceSnapshot"("socialAccountId", "fetchedAt" DESC);

-- AddForeignKey
ALTER TABLE "CreatorSocialAccount" ADD CONSTRAINT "CreatorSocialAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AudienceSnapshot" ADD CONSTRAINT "AudienceSnapshot_socialAccountId_fkey" FOREIGN KEY ("socialAccountId") REFERENCES "CreatorSocialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
