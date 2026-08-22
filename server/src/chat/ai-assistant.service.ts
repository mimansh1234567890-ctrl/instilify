import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
}

@Injectable()
export class AIAssistantService {
  private readonly log = new Logger(AIAssistantService.name);
  private openai: OpenAI;

  constructor(private config: ConfigService) {
    this.openai = new OpenAI({ apiKey: this.config.get('OPENAI_API_KEY', '') });
  }

  async chat(req: ChatRequest): Promise<string> {
    const systemPrompt: ChatMessage = {
      role: 'system',
      content: `You are Instilify AI, an expert creator commerce assistant for both brands and creators.
Your job is to help brands build campaigns, find creators, analyze performance, and help creators with audience insights, caption generation, and pricing.
Keep your responses professional, friendly, concise, and structured. Use bullet points or numbered lists where appropriate for readability.
Do NOT use markdown headers like # or ##. Use emojis tastefully.`,
    };

    // Keep only the last 10 messages for context window to save tokens
    const recentMessages = req.messages.slice(-10);

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [systemPrompt, ...recentMessages],
        temperature: 0.7,
        max_tokens: 800,
      });

      return response.choices[0]?.message?.content || 'I am sorry, I encountered an error.';
    } catch (err) {
      this.log.error('AI Assistant chat failed', err);
      // Fallback
      return "I'm experiencing high traffic right now and couldn't process your request. Could you please try again later?";
    }
  }
}
