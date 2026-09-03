import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ChatGateway } from './chat.gateway';
import { ChatService } from './chat.service';
import { ChatController } from './chat.controller';
import { AIAssistantService } from './ai-assistant.service';
import { SafetyModule } from '../safety/safety.module';

@Module({
  imports: [
    // Blocks are enforced in ChatService, so the module that owns them is a
    // dependency of chat rather than a peer of it.
    SafetyModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get('JWT_SECRET'),
      }),
    }),
  ],
  controllers: [ChatController],
  providers: [ChatGateway, ChatService, AIAssistantService],
  exports: [ChatService],
})
export class ChatModule {}
