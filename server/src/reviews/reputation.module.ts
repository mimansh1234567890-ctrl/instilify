import { Module } from '@nestjs/common';

import { ReputationService } from './reputation.service';

/**
 * A creator's standing, on its own.
 *
 * `ReputationService` depends on nothing but Prisma, and it lived inside
 * `ReviewsModule` because that is where the file sits. Two modules — receipts
 * and gamification — imported the whole of reviews to reach it, which made
 * reviews a dependency of gamification and put a cycle in the way of the
 * obvious thing: awarding a badge when a review arrives.
 *
 * `GamificationService.checkAndAward` had a comment claiming it was "called
 * after milestone completion, review submission, etc.". Nothing called it from
 * either, and this import graph is why.
 */
@Module({
  providers: [ReputationService],
  exports: [ReputationService],
})
export class ReputationModule {}
