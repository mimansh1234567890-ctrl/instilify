import { Controller, Get, Put, Body, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private usersService: UsersService) {}

  @Get('me')
  async getMe(@Req() req: any) {
    return this.usersService.findById(req.user.id);
  }

  @Put('me')
  async updateMe(@Req() req: any, @Body() body: any) {
    return this.usersService.updateProfile(req.user.id, body);
  }

  @Put('me/creator-profile')
  async updateCreatorProfile(@Req() req: any, @Body() body: any) {
    return this.usersService.updateCreatorProfile(req.user.id, body);
  }

  @Put('me/push-token')
  async updatePushToken(@Req() req: any, @Body() body: { pushToken: string }) {
    return this.usersService.updatePushToken(req.user.id, body.pushToken);
  }
}
