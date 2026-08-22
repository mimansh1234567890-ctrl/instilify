import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

export interface CaptionGenerationRequest {
  prompt: string;
  tone: string;
  platform: string;
}

@Injectable()
export class AICaptionGeneratorService {
  private readonly log = new Logger(AICaptionGeneratorService.name);
  private openai: OpenAI;

  constructor(private config: ConfigService) {
    this.openai = new OpenAI({ apiKey: this.config.get('OPENAI_API_KEY', '') });
  }

  async generateCaptions(req: CaptionGenerationRequest): Promise<string[]> {
    const systemPrompt = `You are an expert social media manager and copywriter.
The user will provide a post description, a desired tone, and a target platform.
Your job is to generate exactly 3 distinct caption options for this post.

Format the output strictly as a JSON object containing a "captions" array of 3 strings.
{
  "captions": [
    "Caption 1 text...",
    "Caption 2 text...",
    "Caption 3 text..."
  ]
}

Guidelines:
- Platform rules: If platform is Instagram or TikTok, use relevant emojis and hashtags. If LinkedIn, keep it professional with minimal emojis and business-oriented hashtags. If YouTube, write a concise video description format.
- Tone rules: Adapt the voice directly to the requested tone (e.g., witty, professional, inspiring).
- Return ONLY valid JSON, no markdown formatting outside of the JSON block.`;

    const userPrompt = `Post description: ${req.prompt}\nTone: ${req.tone}\nPlatform: ${req.platform}`;

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.8,
        max_tokens: 600,
        response_format: { type: 'json_object' },
      });

      const content = response.choices[0]?.message?.content || '{"captions":[]}';
      const parsed = JSON.parse(content);
      
      if (!parsed.captions || !Array.isArray(parsed.captions)) {
        throw new Error('Invalid response shape from OpenAI');
      }

      return parsed.captions;
    } catch (err) {
      this.log.error('Caption generation failed', err);
      // Fallback
      return [
        `Here's a great post about: ${req.prompt} ✨ #Trending #${req.platform}`,
        `Excited to share this with you all! 🚀\n\n${req.prompt}\n\nWhat do you think? Let me know below! 👇`,
        `Just dropping this here: ${req.prompt} 💯`
      ];
    }
  }
}
