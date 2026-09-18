import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

@Injectable()
export class AiService {
  private openai: OpenAI;

  constructor(
    private prisma: PrismaService,
    private config: ConfigService
  ) {
    this.openai = new OpenAI({ apiKey: config.get('OPENAI_API_KEY', '') });
  }

  async generateCaption(userId: string, data: { topic: string; tone: string; platforms: string[] }) {
    try {
      const prompt = `Generate a social media caption about: ${data.topic}\nTone: ${data.tone}\nPlatforms: ${data.platforms.join(', ')}\n\nInclude hashtags. Return only the caption text.`;
      
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 300,
        temperature: 0.7,
      });

      const result = response.choices[0]?.message?.content || 'Failed to generate caption.';

      await this.prisma.aiJob.create({
        data: {
          userId,
          type: 'generate_caption',
          input: data,
          output: { result },
          status: 'COMPLETED',
          completedAt: new Date()
        }
      });

      return { caption: result };
    } catch (e) {
      await this.prisma.aiJob.create({
        data: {
          userId,
          type: 'generate_caption',
          input: data,
          output: { error: e.message },
          status: 'FAILED'
        }
      });
      throw new BadRequestException('Caption generation failed');
    }
  }

  async chatAssistance(userId: string, messages: { role: 'user' | 'assistant'; content: string }[]) {
    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'You are an expert creator economy and influencer marketing assistant.' },
          ...messages
        ],
        max_tokens: 500,
      });

      const reply = response.choices[0]?.message?.content || 'I could not process that request.';

      await this.prisma.aiJob.create({
        data: {
          userId,
          type: 'chat_assistance',
          input: { messages },
          output: { reply },
          status: 'COMPLETED',
          completedAt: new Date()
        }
      });

      return { reply };
    } catch {
      throw new BadRequestException('Chat assistance failed');
    }
  }
}
