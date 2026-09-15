import { Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GamificationService } from './gamification.service';

@ApiTags('gamification')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('gamification')
export class GamificationController {
  constructor(private gamification: GamificationService) {}

  @Get('badges')
  @ApiOperation({ summary: 'All available badges' })
  listBadges() {
    return this.gamification.listBadges();
  }

  @Get('badges/mine')
  @ApiOperation({ summary: 'Badges earned by the current user' })
  myBadges(@Req() req: any) {
    return this.gamification.getUserBadges(req.user.id);
  }

  /* Declared above `badges/:userId`: Nest matches in declaration order, and
     below it "progress" would be read as a user id and 404 forever. */
  @Get('badges/progress')
  @ApiOperation({ summary: 'Every badge with the current user\'s progress toward it' })
  badgeProgress(@Req() req: any) {
    return this.gamification.getBadgeProgress(req.user.id);
  }

  @Get('badges/:userId')
  @ApiOperation({ summary: 'Badges earned by a user' })
  userBadges(@Param('userId') userId: string) {
    return this.gamification.getUserBadges(userId);
  }

  @Post('badges/check')
  @ApiOperation({ summary: 'Check and award any earned badges' })
  checkBadges(@Req() req: any) {
    return this.gamification.checkAndAward(req.user.id);
  }

  @Get('score')
  @ApiOperation({ summary: 'My composite creator score' })
  myScore(@Req() req: any) {
    // Subject and viewer are the same person here, so nothing is withheld.
    return this.gamification.getCreatorScore(req.user.id, req.user.id);
  }

  @Get('score/:userId')
  @ApiOperation({
    summary: 'Creator score for a user',
    description:
      "Lifetime earnings are never returned for someone else, and follower and engagement figures follow that creator's showAudienceSize setting.",
  })
  userScore(@Req() req: any, @Param('userId') userId: string) {
    return this.gamification.getCreatorScore(userId, req.user.id);
  }

  @Get('wrapped')
  @ApiOperation({ summary: 'Annual wrapped summary' })
  wrapped(@Req() req: any, @Query('year') year?: number) {
    return this.gamification.getCreatorWrapped(req.user.id, year ?? new Date().getFullYear());
  }

  @Get('growth')
  @ApiOperation({ summary: 'Growth data over time' })
  growth(@Req() req: any, @Query('months') months?: number) {
    return this.gamification.getGrowthData(req.user.id, months ? +months : 6);
  }

  @Get('performance')
  @ApiOperation({ summary: 'Aggregated performance metrics' })
  performance(@Req() req: any) {
    return this.gamification.getPerformanceMetrics(req.user.id);
  }
}
