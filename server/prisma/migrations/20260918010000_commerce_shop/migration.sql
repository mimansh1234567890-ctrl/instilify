-- The one primitive the commerce engine was missing.
--
-- Everything downstream of "a sale happened" already existed: commission terms,
-- per-creator rate overrides, promo codes with redemption limits, a committed
-- pool with a ceiling, accrual states, clawback, settlement through a released
-- escrow. The only ways in required the brand to write and operate backend
-- code, so the engine was reachable in principle and unused in practice.
--
-- This is a verified mapping from an external store to a brand, plus the secret
-- that store signs its webhooks with. Nothing else is added: an order that can
-- be attributed becomes a `Conversion`, which already carries the merchant's own
-- id for the sale and the money. One that cannot is not ours to store.

CREATE TABLE "CommerceShop" (
    "id"             TEXT NOT NULL,
    "brandId"        TEXT NOT NULL,
    "provider"       TEXT NOT NULL,
    "externalId"     TEXT NOT NULL,
    "secretEnc"      TEXT NOT NULL,
    "status"         TEXT NOT NULL DEFAULT 'CONNECTED',
    "connectedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnectedAt" TIMESTAMP(3),
    "lastEventAt"    TIMESTAMP(3),
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommerceShop_pkey" PRIMARY KEY ("id")
);

-- One store belongs to one brand. A second brand claiming the same domain is
-- either a mistake or an attempt to be credited for somebody else's orders, and
-- both should fail at the database rather than at whichever check runs first.
CREATE UNIQUE INDEX "CommerceShop_provider_externalId_key"
  ON "CommerceShop" ("provider", "externalId");

CREATE INDEX "CommerceShop_brandId_status_idx"
  ON "CommerceShop" ("brandId", "status");

ALTER TABLE "CommerceShop"
  ADD CONSTRAINT "CommerceShop_brandId_fkey"
  FOREIGN KEY ("brandId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
