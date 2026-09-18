import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
import { IntegrityModule } from './integrity/integrity.module';
import { UsersModule } from './users/users.module';
import { CampaignsModule } from './campaigns/campaigns.module';
import { ComplianceModule } from './compliance/compliance.module';
import { ChatModule } from './chat/chat.module';
import { WalletModule } from './wallet/wallet.module';
import { NotificationsModule } from './notifications/notifications.module';
import { DiscoverModule } from './discover/discover.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { RequestContextMiddleware } from './common/request-context.middleware';
import { CorrelationIdMiddleware } from './common/correlation-id.middleware';
import { HealthModule } from './health/health.module';
import { PaymentsModule } from './payments/payments.module';
import { LedgerModule } from './ledger/ledger.module';
import { InvoicesModule } from './invoices/invoices.module';
import { CalendarModule } from './calendar/calendar.module';
import { GamificationModule } from './gamification/gamification.module';
import { TaxModule } from './tax/tax.module';
import { AiModule } from './ai/ai.module';
import { ReferralsModule } from './referrals/referrals.module';
import { TeamsModule } from './teams/teams.module';
import { SafetyModule } from './safety/safety.module';
import { PartnershipsModule } from './partnerships/partnerships.module';
import { UploadsModule } from './uploads/uploads.module';
import { PrismaModule } from './common/prisma.module';
import { RedisModule } from './common/redis.module';
import { StorageModule } from './storage/storage.module';
import { ObservabilityModule } from './observability/observability.module';
import { AuditModule } from './audit/audit.module';
import { ContractsModule } from './contracts/contracts.module';
import { DisputesModule } from './disputes/disputes.module';
import { AccountModule } from './account/account.module';
import { CancellationsModule } from './cancellations/cancellations.module';
import { OperationsModule } from './operations/operations.module';
import { TrustModule } from './trust/trust.module';
import { EarningsModule } from './earnings/earnings.module';
import { ContentModule } from './content/content.module';
import { ScheduledTaskModule } from './scheduler/scheduled-task.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { MilestonesModule } from './milestones/milestones.module';
import { OffersModule } from './offers/offers.module';
import { ReviewsModule } from './reviews/reviews.module';
import { CrmModule } from './crm/crm.module';
import { TimelineModule } from './timeline/timeline.module';
import { FinancialModule } from './financial/financial.module';
import { ReceiptsModule } from './receipts/receipts.module';
import { SocialModule } from './social/social.module';
import { TrackingModule } from './tracking/tracking.module';
import { SearchModule } from './search/search.module';
import { ProfileModule } from './profile/profile.module';
import { ProposalsModule } from './proposals/proposals.module';
import { AffiliateModule } from './affiliate/affiliate.module';
import { SavedModule } from './saved/saved.module';
import { SeedingModule } from './seeding/seeding.module';
import { AgencyModule } from './agency/agency.module';
import { validateEnv } from './config/env.validation';
import { requestsPerMinute } from './config/request-rate';
import { RedisThrottlerStorage } from './common/redis-throttler.storage';
import { CommerceModule } from './commerce/commerce.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    /*
     * Nothing limited request rates, so /auth/login and /auth/forgot-password
     * could be hammered. 120/min is generous for real use and still caps a
     * brute-force attempt.
     *
     * The counter lives in Redis rather than in the process. Without a storage
     * the module keeps a `Map` per instance, and this API is meant to scale
     * horizontally — LAUNCH.md says so, the scheduler was built for it — so the
     * documented 120/min was really N × 120 across N replicas, and every deploy
     * reset it. `RedisThrottlerStorage` explains why it fails open.
     */
    ThrottlerModule.forRootAsync({
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [{ ttl: 60_000, limit: requestsPerMinute() }],
        storage,
      }),
    }),
    // First, so its filter and interceptor wrap everything below it.
    ObservabilityModule,
    PrismaModule,
    RedisModule,
    StorageModule,
    AuditModule,
    AuthModule,
    UsersModule,
    CampaignsModule,
    ComplianceModule,
    ChatModule,
    NotificationsModule,
    DiscoverModule,
    AnalyticsModule,
    InvoicesModule,
    ContractsModule,
    DisputesModule,
    AccountModule,
    MilestonesModule,
    ContentModule,
    CancellationsModule,
    OperationsModule,
    IntegrityModule,
    TrustModule,
    EarningsModule,
    ScheduledTaskModule,
    SchedulerModule,
    OffersModule,
    ReviewsModule,
    CrmModule,
    TimelineModule,
    FinancialModule,
    ReceiptsModule,
    SocialModule,
    TrackingModule,
    LedgerModule,
    UploadsModule,
    WalletModule,
    CalendarModule,
    GamificationModule,
    TaxModule,
    ReferralsModule,
    TeamsModule,
    SafetyModule,
    PartnershipsModule,
    AiModule,
    PaymentsModule,
    HealthModule,
    SearchModule,
    ProfileModule,
    ProposalsModule,
    AffiliateModule,
    CommerceModule,
    SavedModule,
    SeedingModule,
    AgencyModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Correlation id first: it stamps the request before anything else reads it.
    consumer
      .apply(CorrelationIdMiddleware)
      .forRoutes('*')
      .apply(RequestContextMiddleware)
      .forRoutes('*');
  }
}
