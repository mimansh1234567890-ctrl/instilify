-- Second half of the provider swap.
--
-- Split from the previous migration because Postgres will not let a newly
-- added enum value be used in the same transaction that added it.
--
-- The type is rebuilt rather than edited: Postgres has no DROP VALUE, so the
-- only way to remove STRIPE is to create the type afresh without it, move
-- every dependent column across, and drop the old one. Three columns depend on
-- it — Wallet.payoutMethod, Transaction.provider, Withdrawal.provider — and
-- missing any one of them makes the DROP TYPE fail.

-- Any row still pointing at STRIPE moves to CASHFREE. Those payout accounts
-- never worked — Stripe could not pay Indian creators out — so there is
-- nothing meaningful being reassigned.
UPDATE "Wallet" SET "payoutMethod" = 'CASHFREE' WHERE "payoutMethod" = 'STRIPE';
UPDATE "Withdrawal" SET "provider" = 'CASHFREE' WHERE "provider" = 'STRIPE';
UPDATE "Transaction" SET "provider" = 'CASHFREE' WHERE "provider" = 'STRIPE';

-- The default references the old type, so it has to go before the swap.
ALTER TABLE "Wallet" ALTER COLUMN "payoutMethod" DROP DEFAULT;

CREATE TYPE "PaymentProvider_new" AS ENUM ('CASHFREE', 'RAZORPAY', 'PAYPAL', 'WISE', 'WALLET');

ALTER TABLE "Wallet"
  ALTER COLUMN "payoutMethod" TYPE "PaymentProvider_new"
  USING ("payoutMethod"::text::"PaymentProvider_new");
ALTER TABLE "Transaction"
  ALTER COLUMN "provider" TYPE "PaymentProvider_new"
  USING ("provider"::text::"PaymentProvider_new");
ALTER TABLE "Withdrawal"
  ALTER COLUMN "provider" TYPE "PaymentProvider_new"
  USING ("provider"::text::"PaymentProvider_new");

DROP TYPE "PaymentProvider";
ALTER TYPE "PaymentProvider_new" RENAME TO "PaymentProvider";

ALTER TABLE "Wallet" ALTER COLUMN "payoutMethod" SET DEFAULT 'CASHFREE';
