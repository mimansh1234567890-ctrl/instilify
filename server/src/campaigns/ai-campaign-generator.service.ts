import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

export interface GeneratedCampaign {
  name: string;
  budget: string;
  timeline: string;
  platforms: string[];
  targetAudience: string;
  deliverables: string[];
  talkingPoints: string[];
}

@Injectable()
export class AICampaignGeneratorService {
  private readonly log = new Logger(AICampaignGeneratorService.name);
  private openai: OpenAI;

  constructor(private config: ConfigService) {
    this.openai = new OpenAI({ apiKey: this.config.get('OPENAI_API_KEY', '') });
  }

  async generateCampaign(prompt: string): Promise<GeneratedCampaign> {
    const systemPrompt = `You are an expert influencer marketing strategist. A brand has provided a rough idea, description, or goal for a campaign. Your job is to instantly draft a comprehensive, structured campaign brief.

Return a JSON object with exactly the following shape:
{
  "name": "<Catchy, professional campaign name>",
  "budget": "<Suggested budget range in INR, e.g., '₹2,50,000 - ₹5,00,000'>",
  "timeline": "<Suggested duration, e.g., '4 weeks'>",
  "platforms": ["<Platform 1>", "<Platform 2>"],
  "targetAudience": "<Brief description of the ideal audience>",
  "deliverables": ["<Deliverable 1>", "<Deliverable 2>", "<Deliverable 3>"],
  "talkingPoints": ["<Key message 1>", "<Key message 2>", "<Key message 3>"]
}

Guidelines:
- If the user specifies a budget, use it; otherwise estimate a realistic Indian market budget.
- Platforms should be selected based on the product/audience (e.g., LinkedIn for B2B, Instagram/TikTok for lifestyle).
- Deliverables must be specific (e.g., '1x YouTube Dedicated Review (5-8 mins)').
- Return ONLY valid JSON. No markdown formatting.`;

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 1000,
        response_format: { type: 'json_object' },
      });

      const content = response.choices[0]?.message?.content || '{}';
      return JSON.parse(content) as GeneratedCampaign;
    } catch (err) {
      this.log.error('AI Campaign generation failed', err);
      // Fallback response so the UI doesn't crash if OpenAI is down/unconfigured
      return {
        name: 'Draft Campaign',
        budget: '₹1,00,000',
        timeline: '30 Days',
        platforms: ['Instagram', 'YouTube'],
        targetAudience: 'Broad Audience',
        deliverables: ['1x Instagram Reel', '1x YouTube Integration'],
        talkingPoints: ['Highlight key features', 'Include call to action'],
      };
    }
  }
}
