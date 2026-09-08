import { Module } from '@nestjs/common';

import { GamificationModule } from '../gamification/gamification.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReferralConversionService } from './referral-conversion.service';
import { ReferralsController } from './referrals.controller';
import { ReferralsService } from './referrals.service';

/**
 * GamificationModule supplies `checkAndAward`, which is what decides whether a
 * converted referral has earned Verified Pro. The decision stays there rather
 * than being copied here: one definition of who qualifies.
 */
@Module({
  imports: [GamificationModule, NotificationsModule],
  controllers: [ReferralsController],
  providers: [ReferralsService, ReferralConversionService],
  exports: [ReferralsService, ReferralConversionService],
})
export class ReferralsModule {}
