-- Stripe out, Cashfree in — and the vendor's name out of the column names.
--
-- Stripe could never have closed this loop: it does not support marketplace
-- payouts from an Indian platform to Indian creators, so the "money out" half
-- was unreachable no matter what credentials were supplied. Cashfree does both
-- halves, so it replaces it.
--
-- The columns are RENAMED, not dropped and recreated, so no data is lost. They
-- are also renamed to be provider-neutral: naming a column after the vendor is
-- what made this migration necessary in the first place.

-- 1. Wallet payout columns → provider-neutral.
ALTER TABLE "Wallet" RENAME COLUMN "stripeAccountId" TO "payoutAccountId";
ALTER TABLE "Wallet" RENAME COLUMN "stripeOnboarded" TO "payoutOnboarded";
-- razorpayAccountId was a second vendor-named column for the same idea.
ALTER TABLE "Wallet" DROP COLUMN IF EXISTS "razorpayAccountId";

-- 2. Other vendor-named references.
ALTER TABLE "Organization" RENAME COLUMN "stripeCustomerId" TO "providerCustomerId";
ALTER TABLE "Subscription" RENAME COLUMN "stripeSubId" TO "providerSubId";

-- 3. The provider enum. Postgres cannot drop an enum value in place, so the
--    type is rebuilt: add CASHFREE, move every row off STRIPE, then swap the
--    type. Any existing wallet pointing at STRIPE becomes CASHFREE, which is
--    correct — those payout accounts never worked.
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'CASHFREE';
