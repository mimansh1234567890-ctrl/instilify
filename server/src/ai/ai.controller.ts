import { Controller, Post, Body, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AiService } from './ai.service';

@ApiTags('ai')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('captions')
  async generateCaption(@Request() req: any, @Body() data: { topic: string; tone: string; platforms: string[] }) {
    return this.aiService.generateCaption(req.user.id, data);
  }

  @Post('chat')
  async chatAssistance(@Request() req: any, @Body() data: { messages: any[] }) {
    return this.aiService.chatAssistance(req.user.id, data.messages);
  }
}
