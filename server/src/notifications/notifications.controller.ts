import { Body, Controller, Get, Put, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { IsStrictBoolean } from '../common/is-strict-boolean';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { NotificationsService } from './notifications.service';
import { NotificationType } from '@prisma/client';

/**
 * Every field optional: a client sends only what it is changing.
 *
 * No `pushPayment` or `pushEscrow`. They are not in the table, so a request
 * carrying them is refused by `forbidNonWhitelisted` rather than accepted and
 * quietly ignored — a setting that appears to save and does nothing is worse
 * than one that is not offered.
 */
class UpdatePushPreferencesDto {
  @IsOptional() @IsStrictBoolean() pushCampaign?: boolean;
  @IsOptional() @IsStrictBoolean() pushApplication?: boolean;
  @IsOptional() @IsStrictBoolean() pushMessage?: boolean;
  @IsOptional() @IsStrictBoolean() pushContract?: boolean;
  @IsOptional() @IsStrictBoolean() pushReview?: boolean;
  @IsOptional() @IsStrictBoolean() pushMilestone?: boolean;
  @IsOptional() @IsStrictBoolean() pushSystem?: boolean;
}

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private notificationsService: NotificationsService) {}

  @Get()
  async findAll(@Req() req: any, @Query('type') type?: NotificationType, @Query('page') page?: number) {
    return this.notificationsService.findAll(req.user.id, { type, page });
  }

  @Get('unread-count')
  async unreadCount(@Req() req: any) {
    const count = await this.notificationsService.getUnreadCount(req.user.id);
    return { count };
  }

  @Put(':id/read')
  async markRead(@Param('id') id: string, @Req() req: any) {
    return this.notificationsService.markRead(id, req.user.id);
  }

  @Put('read-all')
  async markAllRead(@Req() req: any) {
    return this.notificationsService.markAllRead(req.user.id);
  }

  /**
   * What a person is willing to be interrupted about.
   *
   * Push only. The in-app record is always written, because it is where
   * somebody goes to find out what happened to a deal they had money in.
   * Payment and escrow are not in the response at all — see
   * `push-preferences.ts`.
   */
  @Get('preferences')
  @ApiOperation({ summary: 'Which categories may send you a push' })
  preferences(@Req() req: any) {
    return this.notificationsService.preferences(req.user.id);
  }

  @Put('preferences')
  @ApiOperation({
    summary: 'Turn a category of push on or off',
    description:
      'Send only the keys you are changing. Payment and escrow cannot be turned off.',
  })
  updatePreferences(@Req() req: any, @Body() body: UpdatePushPreferencesDto) {
    return this.notificationsService.updatePreferences(req.user.id, body);
  }
}
