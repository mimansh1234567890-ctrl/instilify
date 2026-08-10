-- Refresh tokens were stored as the token itself, so any read of this table
-- handed over a live session for every user listed. They are stored hashed
-- now, and rotated rows are kept rather than deleted so a replayed token is
-- visible instead of merely invalid.
--
-- Existing rows cannot be converted: the plaintext is the secret and hashing
-- it here would leave rows nobody can present. They are dropped, which signs
-- everyone out once.

DELETE FROM "RefreshToken";

ALTER TABLE "RefreshToken" DROP COLUMN IF EXISTS "token";
ALTER TABLE "RefreshToken" ADD COLUMN "tokenHash" TEXT NOT NULL;
ALTER TABLE "RefreshToken" ADD COLUMN "revokedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");
CREATE INDEX "RefreshToken_tokenHash_idx" ON "RefreshToken"("tokenHash");
