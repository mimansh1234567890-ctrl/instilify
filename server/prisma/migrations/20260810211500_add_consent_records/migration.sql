-- A versioned record of what each user consented to and when.
--
-- Consent is not a boolean on the user row: it is an event with a document
-- version and a time, so that re-consent can be required when terms change and
-- so the history survives. This is the storage; it is not, on its own, legal
-- compliance — see docs/DATA_MAP.md.
CREATE TABLE "ConsentRecord" (
  "id"        TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "type"      TEXT NOT NULL,
  "version"   TEXT NOT NULL,
  "accepted"  BOOLEAN NOT NULL DEFAULT true,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConsentRecord_userId_idx" ON "ConsentRecord"("userId");
CREATE INDEX "ConsentRecord_userId_type_idx" ON "ConsentRecord"("userId", "type");

ALTER TABLE "ConsentRecord"
  ADD CONSTRAINT "ConsentRecord_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
