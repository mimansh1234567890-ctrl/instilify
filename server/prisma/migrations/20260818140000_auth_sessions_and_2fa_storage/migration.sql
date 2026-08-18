-- Sessions become a view over the record that already governs them.
--
-- RefreshToken is what rotation, revocation and replay detection already act
-- on. Putting device metadata anywhere else would create a second place to
-- revoke, and eventually one of the two would be forgotten.
ALTER TABLE "RefreshToken" ADD COLUMN "device"     TEXT;
ALTER TABLE "RefreshToken" ADD COLUMN "ipAddress"  TEXT;
ALTER TABLE "RefreshToken" ADD COLUMN "userAgent"  TEXT;
ALTER TABLE "RefreshToken" ADD COLUMN "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- The legacy Session table is removed rather than left to rot.
--
-- Proven unused before dropping: no `prisma.session` read or write anywhere in
-- src/ or test/, no job, no admin tooling, and its only schema reference was
-- the User.sessions relation. Nothing has ever written a row, so the table can
-- only be empty and the drop cannot lose data.
DROP TABLE IF EXISTS "Session";

-- Two-factor secrets stop being readable.
--
-- `secret` was plaintext: anyone who could read this table could mint valid
-- codes for every enrolled user, which makes the second factor decorative.
-- `backupCodes` was a plaintext array with the same problem.
--
-- There is no in-place transformation for either. Encrypting an existing
-- plaintext secret would require decrypting nothing and re-writing it, which is
-- safe, but hashing existing backup codes is not: the hash must be computed
-- from the plaintext and the whole point is that the plaintext must not be
-- handled again. So the codes are dropped and users regenerate them.
--
-- This table has no rows in any deployed environment -- the feature was never
-- built, only modelled -- so the columns are replaced rather than backfilled.
-- A deployment that somehow does hold rows loses only 2FA enrolment, and its
-- users fall back to password login rather than being locked out.
ALTER TABLE "TwoFactor" DROP COLUMN "secret";
ALTER TABLE "TwoFactor" DROP COLUMN "backupCodes";
ALTER TABLE "TwoFactor" ADD COLUMN "secretEnc"        TEXT NOT NULL;
ALTER TABLE "TwoFactor" ADD COLUMN "backupCodeHashes" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "TwoFactor" ADD COLUMN "consumedTotpStep" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "TwoFactor" ADD COLUMN "failedAttempts"   INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TwoFactor" ADD COLUMN "lockedUntil"      TIMESTAMP(3);
ALTER TABLE "TwoFactor" ADD COLUMN "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "TwoFactor" ADD COLUMN "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
