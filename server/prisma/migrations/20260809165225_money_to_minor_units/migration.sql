-- Money columns: double precision -> BIGINT.
--
-- A TYPE change only. The values are NOT rescaled, because they were already
-- in minor units — they were simply being kept in a Float.
--
-- That was worth checking rather than assuming. The proof is in the seed data:
-- a transaction of 237500 is described in the notification beside it as
-- "₹2,375 has been credited", and the app writes `parseFloat(rate) * 100` on
-- the way in and renders `/ 100` on the way out. An earlier draft of this
-- migration multiplied everything by 100 on the assumption that the columns
-- held rupees. It did not ship; this is the corrected version.
--
-- What the change buys is that the unit is now enforced by the type. A Float
-- accepts 19.99 and looks fine until 0.1 + 0.2 !== 0.3 compounds across a
-- ledger; BIGINT rejects the fraction outright.
--
-- ROUND is applied before the cast because ::bigint truncates, and any row
-- carrying floating-point drift (2374.9999999) should land on its intended
-- value rather than one paisa below it.

-- CreatorProfile
ALTER TABLE "CreatorProfile"
  ALTER COLUMN "ratePerPost" DROP DEFAULT,
  ALTER COLUMN "ratePerPost" TYPE BIGINT USING ROUND("ratePerPost")::bigint,
  ALTER COLUMN "ratePerStory" DROP DEFAULT,
  ALTER COLUMN "ratePerStory" TYPE BIGINT USING ROUND("ratePerStory")::bigint,
  ALTER COLUMN "ratePerReel" DROP DEFAULT,
  ALTER COLUMN "ratePerReel" TYPE BIGINT USING ROUND("ratePerReel")::bigint,
  ALTER COLUMN "ratePerVideo" DROP DEFAULT,
  ALTER COLUMN "ratePerVideo" TYPE BIGINT USING ROUND("ratePerVideo")::bigint,
  ALTER COLUMN "minimumBudget" DROP DEFAULT,
  ALTER COLUMN "minimumBudget" TYPE BIGINT USING ROUND("minimumBudget")::bigint,
  ALTER COLUMN "totalEarnings" DROP DEFAULT,
  ALTER COLUMN "totalEarnings" TYPE BIGINT USING ROUND("totalEarnings")::bigint;
ALTER TABLE "CreatorProfile" ALTER COLUMN "ratePerPost" SET DEFAULT 0;
ALTER TABLE "CreatorProfile" ALTER COLUMN "ratePerStory" SET DEFAULT 0;
ALTER TABLE "CreatorProfile" ALTER COLUMN "ratePerReel" SET DEFAULT 0;
ALTER TABLE "CreatorProfile" ALTER COLUMN "ratePerVideo" SET DEFAULT 0;
ALTER TABLE "CreatorProfile" ALTER COLUMN "minimumBudget" SET DEFAULT 0;
ALTER TABLE "CreatorProfile" ALTER COLUMN "totalEarnings" SET DEFAULT 0;

-- BrandProfile
ALTER TABLE "BrandProfile"
  ALTER COLUMN "budgetRangeMin" DROP DEFAULT,
  ALTER COLUMN "budgetRangeMin" TYPE BIGINT USING ROUND("budgetRangeMin")::bigint,
  ALTER COLUMN "budgetRangeMax" DROP DEFAULT,
  ALTER COLUMN "budgetRangeMax" TYPE BIGINT USING ROUND("budgetRangeMax")::bigint,
  ALTER COLUMN "totalSpent" DROP DEFAULT,
  ALTER COLUMN "totalSpent" TYPE BIGINT USING ROUND("totalSpent")::bigint;
ALTER TABLE "BrandProfile" ALTER COLUMN "budgetRangeMin" SET DEFAULT 0;
ALTER TABLE "BrandProfile" ALTER COLUMN "budgetRangeMax" SET DEFAULT 0;
ALTER TABLE "BrandProfile" ALTER COLUMN "totalSpent" SET DEFAULT 0;

-- Campaign
ALTER TABLE "Campaign"
  ALTER COLUMN "budgetTotal" DROP DEFAULT,
  ALTER COLUMN "budgetTotal" TYPE BIGINT USING ROUND("budgetTotal")::bigint,
  ALTER COLUMN "budgetPerCreator" DROP DEFAULT,
  ALTER COLUMN "budgetPerCreator" TYPE BIGINT USING ROUND("budgetPerCreator")::bigint,
  ALTER COLUMN "budgetSpent" DROP DEFAULT,
  ALTER COLUMN "budgetSpent" TYPE BIGINT USING ROUND("budgetSpent")::bigint;
ALTER TABLE "Campaign" ALTER COLUMN "budgetSpent" SET DEFAULT 0;

-- CampaignApplication
ALTER TABLE "CampaignApplication"
  ALTER COLUMN "proposedRate" DROP DEFAULT,
  ALTER COLUMN "proposedRate" TYPE BIGINT USING ROUND("proposedRate")::bigint;

-- Milestone
ALTER TABLE "Milestone"
  ALTER COLUMN "amount" DROP DEFAULT,
  ALTER COLUMN "amount" TYPE BIGINT USING ROUND("amount")::bigint;

-- Contract
ALTER TABLE "Contract"
  ALTER COLUMN "totalAmount" DROP DEFAULT,
  ALTER COLUMN "totalAmount" TYPE BIGINT USING ROUND("totalAmount")::bigint;

-- Wallet
ALTER TABLE "Wallet"
  ALTER COLUMN "balance" DROP DEFAULT,
  ALTER COLUMN "balance" TYPE BIGINT USING ROUND("balance")::bigint,
  ALTER COLUMN "pending" DROP DEFAULT,
  ALTER COLUMN "pending" TYPE BIGINT USING ROUND("pending")::bigint,
  ALTER COLUMN "totalEarned" DROP DEFAULT,
  ALTER COLUMN "totalEarned" TYPE BIGINT USING ROUND("totalEarned")::bigint,
  ALTER COLUMN "totalWithdrawn" DROP DEFAULT,
  ALTER COLUMN "totalWithdrawn" TYPE BIGINT USING ROUND("totalWithdrawn")::bigint,
  ALTER COLUMN "autoWithdrawThreshold" DROP DEFAULT,
  ALTER COLUMN "autoWithdrawThreshold" TYPE BIGINT USING ROUND("autoWithdrawThreshold")::bigint;
ALTER TABLE "Wallet" ALTER COLUMN "balance" SET DEFAULT 0;
ALTER TABLE "Wallet" ALTER COLUMN "pending" SET DEFAULT 0;
ALTER TABLE "Wallet" ALTER COLUMN "totalEarned" SET DEFAULT 0;
ALTER TABLE "Wallet" ALTER COLUMN "totalWithdrawn" SET DEFAULT 0;

-- Escrow
ALTER TABLE "Escrow"
  ALTER COLUMN "amount" DROP DEFAULT,
  ALTER COLUMN "amount" TYPE BIGINT USING ROUND("amount")::bigint,
  ALTER COLUMN "platformFee" DROP DEFAULT,
  ALTER COLUMN "platformFee" TYPE BIGINT USING ROUND("platformFee")::bigint,
  ALTER COLUMN "creatorAmount" DROP DEFAULT,
  ALTER COLUMN "creatorAmount" TYPE BIGINT USING ROUND("creatorAmount")::bigint;
ALTER TABLE "Escrow" ALTER COLUMN "platformFee" SET DEFAULT 0;

-- Transaction
ALTER TABLE "Transaction"
  ALTER COLUMN "amount" DROP DEFAULT,
  ALTER COLUMN "amount" TYPE BIGINT USING ROUND("amount")::bigint,
  ALTER COLUMN "fee" DROP DEFAULT,
  ALTER COLUMN "fee" TYPE BIGINT USING ROUND("fee")::bigint,
  ALTER COLUMN "netAmount" DROP DEFAULT,
  ALTER COLUMN "netAmount" TYPE BIGINT USING ROUND("netAmount")::bigint;
ALTER TABLE "Transaction" ALTER COLUMN "fee" SET DEFAULT 0;

-- Invoice
ALTER TABLE "Invoice"
  ALTER COLUMN "subtotal" DROP DEFAULT,
  ALTER COLUMN "subtotal" TYPE BIGINT USING ROUND("subtotal")::bigint,
  ALTER COLUMN "taxAmount" DROP DEFAULT,
  ALTER COLUMN "taxAmount" TYPE BIGINT USING ROUND("taxAmount")::bigint,
  ALTER COLUMN "discount" DROP DEFAULT,
  ALTER COLUMN "discount" TYPE BIGINT USING ROUND("discount")::bigint,
  ALTER COLUMN "total" DROP DEFAULT,
  ALTER COLUMN "total" TYPE BIGINT USING ROUND("total")::bigint;
ALTER TABLE "Invoice" ALTER COLUMN "taxAmount" SET DEFAULT 0;
ALTER TABLE "Invoice" ALTER COLUMN "discount" SET DEFAULT 0;

-- Withdrawal
ALTER TABLE "Withdrawal"
  ALTER COLUMN "amount" DROP DEFAULT,
  ALTER COLUMN "amount" TYPE BIGINT USING ROUND("amount")::bigint,
  ALTER COLUMN "fee" DROP DEFAULT,
  ALTER COLUMN "fee" TYPE BIGINT USING ROUND("fee")::bigint,
  ALTER COLUMN "netAmount" DROP DEFAULT,
  ALTER COLUMN "netAmount" TYPE BIGINT USING ROUND("netAmount")::bigint;
ALTER TABLE "Withdrawal" ALTER COLUMN "fee" SET DEFAULT 0;

-- CrmDeal
ALTER TABLE "CrmDeal"
  ALTER COLUMN "value" DROP DEFAULT,
  ALTER COLUMN "value" TYPE BIGINT USING ROUND("value")::bigint;
ALTER TABLE "CrmDeal" ALTER COLUMN "value" SET DEFAULT 0;

-- Dispute
ALTER TABLE "Dispute"
  ALTER COLUMN "amountBrand" DROP DEFAULT,
  ALTER COLUMN "amountBrand" TYPE BIGINT USING ROUND("amountBrand")::bigint,
  ALTER COLUMN "amountCreator" DROP DEFAULT,
  ALTER COLUMN "amountCreator" TYPE BIGINT USING ROUND("amountCreator")::bigint;

-- CampaignMetric
ALTER TABLE "CampaignMetric"
  ALTER COLUMN "spend" DROP DEFAULT,
  ALTER COLUMN "spend" TYPE BIGINT USING ROUND("spend")::bigint,
  ALTER COLUMN "revenue" DROP DEFAULT,
  ALTER COLUMN "revenue" TYPE BIGINT USING ROUND("revenue")::bigint;
ALTER TABLE "CampaignMetric" ALTER COLUMN "spend" SET DEFAULT 0;
ALTER TABLE "CampaignMetric" ALTER COLUMN "revenue" SET DEFAULT 0;

-- ReferralCode
ALTER TABLE "ReferralCode"
  ALTER COLUMN "totalEarned" DROP DEFAULT,
  ALTER COLUMN "totalEarned" TYPE BIGINT USING ROUND("totalEarned")::bigint;
ALTER TABLE "ReferralCode" ALTER COLUMN "totalEarned" SET DEFAULT 0;

-- Referral
ALTER TABLE "Referral"
  ALTER COLUMN "rewardAmount" DROP DEFAULT,
  ALTER COLUMN "rewardAmount" TYPE BIGINT USING ROUND("rewardAmount")::bigint;

-- AiJob
ALTER TABLE "AiJob"
  ALTER COLUMN "cost" DROP DEFAULT,
  ALTER COLUMN "cost" TYPE BIGINT USING ROUND("cost")::bigint;
ALTER TABLE "AiJob" ALTER COLUMN "cost" SET DEFAULT 0;

-- The one value that does change.
--
-- Wallet.autoWithdrawThreshold defaulted to 500, which is ambiguous: ₹5 read as
-- paise, ₹500 read as rupees. Nothing in the codebase reads this column, so
-- neither reading is load-bearing — and ₹5 is not a plausible threshold for
-- automatically emptying a wallet. Set to ₹500 expressed in paise.
ALTER TABLE "Wallet" ALTER COLUMN "autoWithdrawThreshold" SET DEFAULT 50000;
UPDATE "Wallet" SET "autoWithdrawThreshold" = 50000 WHERE "autoWithdrawThreshold" = 500;
