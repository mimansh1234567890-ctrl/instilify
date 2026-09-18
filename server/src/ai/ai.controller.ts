import { Controller, Post, Body, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AiService } from './ai.service';

/**
 * Both bodies here were inline types, which compile to `Object` and are
 * therefore not validated at all — and both are spread into a paid provider
 * call by an endpoint any signed-in account can reach.
 *
 * `platforms` was `.join(', ')`ed without being an array, so a string turned
 * into a 500. `messages` was spread into the completion request whole, so a
 * caller could send `{ role: 'system' }` and replace the instructions the
 * assistant was given, or a megabyte of text and bill it to us.
 */
class CaptionDto {
  @IsString() @Length(1, 500) topic: string;
  @IsString() @Length(1, 60) tone: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  platforms: string[];
}

/**
 * A turn in the conversation.
 *
 * `system` is deliberately not allowed. The system message is the one thing
 * the caller must not be able to write: it is where the assistant is told what
 * it is, and a caller who can set it can make the endpoint do something else
 * entirely on our account.
 */
class ChatMessageDto {
  @IsIn(['user', 'assistant']) role: 'user' | 'assistant';
  @IsString() @Length(1, 4000) content: string;
}

class ChatDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ChatMessageDto)
  messages: ChatMessageDto[];
}

@ApiTags('ai')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('captions')
  async generateCaption(@Request() req: any, @Body() data: CaptionDto) {
    return this.aiService.generateCaption(req.user.id, data);
  }

  @Post('chat')
  async chatAssistance(@Request() req: any, @Body() data: ChatDto) {
    return this.aiService.chatAssistance(req.user.id, data.messages);
  }
}
