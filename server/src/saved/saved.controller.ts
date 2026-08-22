import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';

@ApiTags('saved')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('saved')
export class SavedController {

  @Get()
  @ApiOperation({ summary: 'Returns saved brands, campaigns, or creators' })
  async getSaved(@Req() req: any) {
    return {
      saved: []
    };
  }
}
