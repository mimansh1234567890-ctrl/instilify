import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Body,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { ContentPlatform } from '@prisma/client';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SocialService } from './social.service';

@ApiTags('social-accounts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('social-accounts')
export class SocialController {
  constructor(private socialService: SocialService) {}

  @Get()
  @ApiOperation({ summary: 'List your connected social accounts' })
  async list(@Req() req: any) {
    return this.socialService.listAccounts(req.user.id);
  }

  @Post('connect/:platform')
  @ApiOperation({ summary: 'Get an OAuth URL to connect a platform' })
  async connect(
    @Req() req: any,
    @Param('platform') platform: ContentPlatform,
    @Body('redirectUri') redirectUri: string,
  ) {
    const url = this.socialService.getConnectUrl(req.user.id, platform, redirectUri);
    return { url };
  }

  @Post('connect/:platform/simulate')
  @ApiOperation({ summary: 'Simulate connecting a platform for Phase 0' })
  async simulateConnect(
    @Req() req: any,
    @Param('platform') platform: ContentPlatform,
  ) {
    return this.socialService.simulateConnect(req.user.id, platform);
  }

  @Get('callback/:platform')
  @ApiOperation({ summary: 'OAuth callback — validates state and stores connection' })
  async callback(
    @Req() req: any,
    @Param('platform') platform: ContentPlatform,
    @Query('state') state: string,
    @Query('code') code: string,
    @Query('redirectUri') redirectUri: string,
  ) {
    return this.socialService.handleCallback(req.user.id, state, code, redirectUri);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Disconnect a social account (clears tokens, keeps history)' })
  async disconnect(@Req() req: any, @Param('id') id: string) {
    return this.socialService.disconnect(req.user.id, id);
  }

  @Post(':id/sync')
  @ApiOperation({ summary: 'Manually trigger a re-sync' })
  async triggerSync(@Req() req: any, @Param('id') id: string) {
    return this.socialService.triggerSync(req.user.id, id);
  }
}
