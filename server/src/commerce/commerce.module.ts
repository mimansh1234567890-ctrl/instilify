import { Module } from '@nestjs/common';

import { AffiliateModule } from '../affiliate/affiliate.module';
import { AuditModule } from '../audit/audit.module';
import { CommerceController } from './commerce.controller';
import { CommerceShopsService } from './commerce-shops.service';
import { CommerceWebhooksService } from './commerce-webhooks.service';

/**
 * The boundary between a merchant's store and the commission engine.
 *
 * It owns one model and no business rules: every rule about what a sale earns
 * already lives in `AffiliateModule`, which this composes rather than copies.
 */
@Module({
  imports: [AffiliateModule, AuditModule],
  controllers: [CommerceController],
  providers: [CommerceShopsService, CommerceWebhooksService],
  // CommerceWebhooksService is exported for the nightly purge of parked
  // refunds, which the scheduler owns; nothing else outside this module
  // calls it.
  exports: [CommerceShopsService, CommerceWebhooksService],
})
export class CommerceModule {}
