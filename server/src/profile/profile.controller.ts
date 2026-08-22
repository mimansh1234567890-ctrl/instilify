import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';

@ApiTags('profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('profile')
export class ProfileController {

  @Get('media-kit')
  @ApiOperation({ summary: 'Returns the user\'s media kit data' })
  async getMediaKit(@Req() req: any) {
    return {
      mediaKit: {
        followers: 0,
        demographics: {},
        pastWorks: []
      }
    };
  }

  @Get('rate-card')
  @ApiOperation({ summary: 'Returns the creator\'s pricing structure' })
  async getRateCard(@Req() req: any) {
    return {
      rateCard: []
    };
  }

  @Get('portfolio')
  @ApiOperation({ summary: 'Returns a curated list of past campaigns' })
  async getPortfolio(@Req() req: any) {
    return {
      portfolio: []
    };
  }
}
