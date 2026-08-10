-- Every foreign-key column that had no index gets one.
--
-- An unindexed FK is a sequential scan on any join or filter over it, and a
-- sequential scan on every cascade delete of the parent. Invisible at seed
-- scale, a real cost at ten thousand rows. Several of these are on live query
-- paths: disputes filter on filedBy/against and look up by escrowId,
-- withdrawals join walletId, invoices filter campaignId.
--
-- Names follow Prisma's own convention (<Model>_<column>_idx) so schema.prisma
-- can carry a matching @@index without the next `migrate` reporting drift.
-- IF NOT EXISTS so this is safe to re-run.

CREATE INDEX IF NOT EXISTS "AuditLog_orgId_idx" ON "AuditLog"("orgId");
CREATE INDEX IF NOT EXISTS "Automation_orgId_idx" ON "Automation"("orgId");
CREATE INDEX IF NOT EXISTS "BrandProfile_orgId_idx" ON "BrandProfile"("orgId");
CREATE INDEX IF NOT EXISTS "CalendarEvent_campaignId_idx" ON "CalendarEvent"("campaignId");
CREATE INDEX IF NOT EXISTS "CalendarEvent_milestoneId_idx" ON "CalendarEvent"("milestoneId");
CREATE INDEX IF NOT EXISTS "Campaign_orgId_idx" ON "Campaign"("orgId");
CREATE INDEX IF NOT EXISTS "Contract_parentId_idx" ON "Contract"("parentId");
CREATE INDEX IF NOT EXISTS "Contract_templateId_idx" ON "Contract"("templateId");
CREATE INDEX IF NOT EXISTS "CrmActivity_ownerId_idx" ON "CrmActivity"("ownerId");
CREATE INDEX IF NOT EXISTS "CrmDeal_contactId_idx" ON "CrmDeal"("contactId");
CREATE INDEX IF NOT EXISTS "CrmDeal_orgId_idx" ON "CrmDeal"("orgId");
CREATE INDEX IF NOT EXISTS "Dispute_against_idx" ON "Dispute"("against");
CREATE INDEX IF NOT EXISTS "Dispute_escrowId_idx" ON "Dispute"("escrowId");
CREATE INDEX IF NOT EXISTS "Dispute_filedBy_idx" ON "Dispute"("filedBy");
CREATE INDEX IF NOT EXISTS "Dispute_resolvedBy_idx" ON "Dispute"("resolvedBy");
CREATE INDEX IF NOT EXISTS "Escrow_milestoneId_idx" ON "Escrow"("milestoneId");
CREATE INDEX IF NOT EXISTS "Invoice_campaignId_idx" ON "Invoice"("campaignId");
CREATE INDEX IF NOT EXISTS "Invoice_contractId_idx" ON "Invoice"("contractId");
CREATE INDEX IF NOT EXISTS "Message_replyToId_idx" ON "Message"("replyToId");
CREATE INDEX IF NOT EXISTS "PortfolioItem_campaignId_idx" ON "PortfolioItem"("campaignId");
CREATE INDEX IF NOT EXISTS "Referral_codeId_idx" ON "Referral"("codeId");
CREATE INDEX IF NOT EXISTS "Review_reviewerId_idx" ON "Review"("reviewerId");
CREATE INDEX IF NOT EXISTS "UserBadge_badgeId_idx" ON "UserBadge"("badgeId");
CREATE INDEX IF NOT EXISTS "Withdrawal_walletId_idx" ON "Withdrawal"("walletId");
