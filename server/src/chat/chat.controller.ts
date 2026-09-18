import { Controller, Get, Post, Body, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { IsOptional, IsString, IsUrl, Length } from 'class-validator';

import { ChatGateway } from './chat.gateway';
import { ChatService } from './chat.service';
import { AIAssistantService } from './ai-assistant.service';
import { MAX_MESSAGE_LENGTH } from './message-input';
import { Type } from 'class-transformer';
import { ValidateNested, IsArray, IsIn } from 'class-validator';

class SendMessageDto {
  @IsString() @Length(1, MAX_MESSAGE_LENGTH) text: string;
  @IsOptional() @IsUrl({ require_tld: false }) attachmentUrl?: string;
}

class AIChatMessageDto {
  @IsIn(['user', 'assistant', 'system']) role: 'user' | 'assistant' | 'system';
  @IsString() @Length(1, 4000) content: string;
}

class AIChatPromptDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AIChatMessageDto)
  messages: AIChatMessageDto[];
}


/** The other person, as a class: an inline type is not validated at all. */
class StartConversationDto {
  @IsString() @Length(1, 64) userId: string;
}

@ApiTags('chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('chat')
export class ChatController {
  constructor(
    private chatService: ChatService,
    private gateway: ChatGateway,
    private aiAssistant: AIAssistantService,
  ) {}

  @Post('ai')
  async chatWithAi(@Body() body: AIChatPromptDto) {
    const reply = await this.aiAssistant.chat(body);
    return { content: reply };
  }


  @Get('conversations')
  async getConversations(@Req() req: any) {
    return this.chatService.getConversations(req.user.id);
  }

  @Post('conversations')
  async createConversation(@Req() req: any, @Body() body: StartConversationDto) {
    return this.chatService.getOrCreateConversation(req.user.id, body.userId);
  }

  /**
   * Sends a message over HTTP.
   *
   * Sending was websocket-only, so a user whose socket had dropped — a flaky
   * train, a backgrounded app, a proxy that does not pass upgrades — could
   * read a conversation and had no way to reply. The socket stays the fast
   * path; this is the one that still works when it is not there.
   *
   * Deliberately the same service call the gateway makes, so membership is
   * checked identically and there is one definition of what sending means.
   */
  @Post('conversations/:id/messages')
  async sendMessage(@Req() req: any, @Param('id') id: string, @Body() body: SendMessageDto) {
    const message = await this.chatService.sendMessage(
      id,
      req.user.id,
      body.text,
      body.attachmentUrl,
    );
    // Everyone already in the room should see it now, not on next reload.
    this.gateway.broadcastMessage(id, message);
    return message;
  }

  @Get('conversations/:id/messages')
  async getMessages(
    @Req() req: any,
    @Param('id') id: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: number,
  ) {
    return this.chatService.getMessages(id, req.user.id, cursor, limit);
  }
}
