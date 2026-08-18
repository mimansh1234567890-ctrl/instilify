-- Why a token was revoked changes what happens when it is presented again.
--
-- Presenting a rotated token is evidence that a copy is in circulation, and the
-- response -- ending every session for that user -- is correct for theft. It
-- was also being applied to a device the user had deliberately signed out, so
-- "sign this device out" ended every other session the moment that device
-- retried.
--
-- Nullable, and existing rows are deliberately left NULL rather than
-- backfilled: every one of them was revoked under rotation semantics, where
-- presenting the token really was replay evidence. refreshTokens() reads NULL
-- as REPLAY, so historical rows keep exactly the behaviour they were written
-- under. Guessing a friendlier reason for them would silently weaken the
-- detection that already protects those accounts.
CREATE TYPE "RevokeReason" AS ENUM ('ROTATED', 'USER_REVOKED', 'REPLAY');
ALTER TABLE "RefreshToken" ADD COLUMN "revokedReason" "RevokeReason";
