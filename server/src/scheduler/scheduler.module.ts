import { Module } from '@nestjs/common';

import { AccountModule } from '../account/account.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { AffiliateModule } from '../affiliate/affiliate.module';
import { AuthModule } from '../auth/auth.module';
import { CommerceModule } from '../commerce/commerce.module';
import { IntegrityModule } from '../integrity/integrity.module';
import { PartnershipsModule } from '../partnerships/partnerships.module';

import { OffersModule } from '../offers/offers.module';
import { SocialModule } from '../social/social.module';
import { ScheduledTaskModule } from './scheduled-task.module';
import { SchedulerWorker } from './worker.service';
import { TaskHandlersService } from './task-handlers.service';

/**
 * The worker and its jobs.
 *
 * Imports the domain services it orchestrates. It reimplements none of them —
 * offer expiry is `OffersService.expireIfDue`, audience sync is
 * `SocialSyncService.syncAccount`, and no handler here moves money.
 */
@Module({
  imports: [
    AccountModule,
    AnalyticsModule,
    AffiliateModule,
    // Supplies MagicLinkService for the nightly purge.
    AuthModule,
    // Supplies CommerceWebhooksService for the nightly purge of parked refunds.
    CommerceModule,
    // Supplies IntegrityService for the nightly sweep of the money invariants.
    IntegrityModule,
    PartnershipsModule,
    ScheduledTaskModule,
    OffersModule,
    SocialModule,
  ],
  providers: [TaskHandlersService, SchedulerWorker],
  exports: [SchedulerWorker],
})
export class SchedulerModule {}

