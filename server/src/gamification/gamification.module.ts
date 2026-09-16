import { Module } from '@nestjs/common';
import { GamificationController } from './gamification.controller';
import { GamificationService } from './gamification.service';
import { ReputationModule } from '../reviews/reputation.module';

@Module({
  /*
   * Reputation only. Importing the whole of reviews made reviews a dependency
   * of gamification, and a review arriving is one of the things that should
   * award a badge — so the cycle sat exactly where the wiring needed to go.
   */
  imports: [ReputationModule],
  controllers: [GamificationController],
  providers: [GamificationService],
  exports: [GamificationService],
})
export class GamificationModule {}
