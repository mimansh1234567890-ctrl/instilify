-- One order, one conversion — whatever discount code it arrived under.
--
-- `AffiliateService.redeem` deduplicates a sale on (promoCodeId, externalId).
-- A *different* code opens a different deduplication scope, so one order
-- delivered twice naming two creators produced two conversions and two
-- commissions for one economic sale. Webhook deduplication is not economic
-- idempotency, and this is the difference.
--
-- `shopId` is nullable and Postgres treats NULLs as distinct, so this
-- constrains only sales that arrived through a connected store. That is the
-- intent rather than an oversight: two brands reporting their own order "1001"
-- through the API are two different sales and always were, and the brand owns
-- the uniqueness of an id it supplies itself.

ALTER TABLE "Conversion" ADD COLUMN "shopId" TEXT;

ALTER TABLE "Conversion"
  ADD CONSTRAINT "Conversion_shopId_fkey"
  FOREIGN KEY ("shopId") REFERENCES "CommerceShop"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Conversion_shopId_externalId_key"
  ON "Conversion" ("shopId", "externalId");

CREATE INDEX "Conversion_shopId_idx" ON "Conversion" ("shopId");
