import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { fromMinor } from '../common/money';

/**
 * Generates personalized AI insights for creators.
 *
 * Collects real data from the creator's profile, social accounts, campaign
 * history, and earnings, then feeds it to a language model for structured
 * recommendations. Results are cached for 24 hours per creator — insights
 * don't change minute-to-minute, and re-generating them on every page load
 * would burn OpenAI credits for nothing.
 *
 * The fallback path returns a static set of generic best-practice insights
 * when the AI is unavailable or the creator has no data, so the screen is
 * never empty.
 */

export type InsightPriority = 'high' | 'medium' | 'low';

export interface CreatorInsight {
  priority: InsightPriority;
  title: string;
  subtitle: string;
  detail: string;
  impact: string;
  category: 'content' | 'growth' | 'monetization' | 'engagement' | 'platform';
}

export interface InsightsResponse {
  score: number;
  label: string;
  insights: CreatorInsight[];
  source: 'ai' | 'fallback' | 'cache';
  generatedAt: string;
}

/** 24 hours. */
const CACHE_TTL_S = 86_400;

@Injectable()
export class AIInsightsService {
  private readonly log = new Logger(AIInsightsService.name);
  private openai: OpenAI;

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private config: ConfigService,
  ) {
    this.openai = new OpenAI({ apiKey: config.get('OPENAI_API_KEY', '') });
  }

  async getInsights(userId: string): Promise<InsightsResponse> {
    // Check cache first
    const cacheKey = `ai-insights:${userId}`;
    const cached = await this.redis.getCache<InsightsResponse>(cacheKey);
    if (cached) return { ...cached, source: 'cache' };

    // Gather real data about this creator
    const profile = await this.gatherCreatorData(userId);
    if (!profile) return this.fallbackInsights();

    try {
      const result = await this.generateWithAI(profile);
      await this.redis.setCache(cacheKey, result, CACHE_TTL_S);
      return result;
    } catch (err) {
      this.log.warn(`AI insights generation failed for ${userId}, using fallback`);
      return this.fallbackInsights();
    }
  }

  /** Force-refresh insights, bypassing cache. */
  async refreshInsights(userId: string): Promise<InsightsResponse> {
    const cacheKey = `ai-insights:${userId}`;
    const profile = await this.gatherCreatorData(userId);
    if (!profile) return this.fallbackInsights();

    try {
      const result = await this.generateWithAI(profile);
      await this.redis.setCache(cacheKey, result, CACHE_TTL_S);
      return result;
    } catch (err) {
      this.log.warn(`AI insights refresh failed for ${userId}, using fallback`);
      return this.fallbackInsights();
    }
  }

  private async gatherCreatorData(userId: string) {
    const [user, campaigns, earnings, socials] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        include: {
          creatorProfile: true,
        },
      }),
      this.prisma.campaignApplication.findMany({
        where: { creatorId: userId },
        include: { campaign: { select: { title: true, status: true, niche: true } } },
        take: 20,
        orderBy: { appliedAt: 'desc' },
      }),
      this.prisma.transaction.findMany({
        where: { userId, amount: { gt: 0 }, status: 'COMPLETED' },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { amount: true, createdAt: true },
      }),
      this.prisma.creatorSocialAccount.findMany({
        where: { userId, status: 'CONNECTED' },
        include: {
          snapshots: {
            orderBy: { fetchedAt: 'desc' },
            take: 2, // Current + previous for growth delta
            select: { followers: true, mediaCount: true, totalViews: true, fetchedAt: true },
          },
        },
      }),
    ]);

    if (!user?.creatorProfile) return null;

    const cp = user.creatorProfile;
    const totalEarned = earnings.reduce((sum, tx) => sum + Number(tx.amount), 0);
    const completedDeals = campaigns.filter(a => a.status === 'COMPLETED').length;
    const acceptedDeals = campaigns.filter(a => a.status === 'ACCEPTED').length;

    // Build platform summary
    const platforms = socials.map(sa => {
      const current = sa.snapshots[0];
      const previous = sa.snapshots[1];
      const followerGrowth = current && previous
        ? current.followers - previous.followers
        : 0;
      return {
        platform: sa.platform,
        followers: current?.followers ?? 0,
        mediaCount: current?.mediaCount ?? 0,
        followerGrowth,
      };
    });

    return {
      name: user.name,
      niche: cp.niche ?? 'General',
      totalFollowers: cp.totalFollowers,
      avgEngagement: cp.avgEngagement,
      ratePerPost: fromMinor(cp.ratePerPost),
      totalEarned: fromMinor(BigInt(totalEarned)),
      dealsApplied: campaigns.length,
      dealsAccepted: acceptedDeals,
      dealsCompleted: completedDeals,
      platforms,
      recentCampaignNiches: [...new Set(campaigns.map(c => (c as any).campaign?.niche).filter(Boolean))].slice(0, 5),
    };
  }

  private async generateWithAI(profile: NonNullable<Awaited<ReturnType<typeof this.gatherCreatorData>>>): Promise<InsightsResponse> {
    const prompt = `You are an AI creator coach for Instilify, an influencer marketing platform. Analyze this creator's data and provide personalized, actionable insights.

Creator Profile:
- Name: ${profile.name}
- Niche: ${profile.niche}
- Total Followers: ${profile.totalFollowers}
- Avg Engagement: ${profile.avgEngagement}%
- Rate per Post: ₹${profile.ratePerPost}
- Total Earned: ₹${profile.totalEarned}
- Deals Applied: ${profile.dealsApplied}
- Deals Accepted: ${profile.dealsAccepted}
- Deals Completed: ${profile.dealsCompleted}
- Recent Campaign Niches: ${profile.recentCampaignNiches.join(', ') || 'None'}
- Platforms: ${profile.platforms.map(p => `${p.platform}: ${p.followers} followers (${p.followerGrowth >= 0 ? '+' : ''}${p.followerGrowth} growth), ${p.mediaCount} posts`).join('; ')}

Provide a JSON response with exactly this shape:
{
  "score": <number 0-100, overall creator health score>,
  "label": <"Excellent"|"Great"|"Good"|"Needs Work"|"Getting Started">,
  "insights": [
    {
      "priority": "high"|"medium"|"low",
      "title": "<short actionable title>",
      "subtitle": "<one-line summary with a specific metric>",
      "detail": "<2-3 sentence detailed recommendation with specific numbers>",
      "impact": "<estimated impact, e.g. 'Est. +15K followers/month'>",
      "category": "content"|"growth"|"monetization"|"engagement"|"platform"
    }
  ]
}

Rules:
- Provide exactly 6 insights: 2 high, 2 medium, 2 low priority
- Be specific — reference actual numbers from the profile
- If engagement is above 5%, praise it. If below 2%, flag it.
- If rate per post seems low for the follower count, suggest increasing rates
- If deal completion rate is low, suggest improving reliability
- Reference specific platforms they're on
- Return ONLY valid JSON, no markdown or explanation`;

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.4,
      max_tokens: 1500,
      response_format: { type: 'json_object' },
    });

    const content = response.choices[0]?.message?.content || '{}';
    const parsed = JSON.parse(content);

    return {
      score: parsed.score ?? 50,
      label: parsed.label ?? 'Good',
      insights: (parsed.insights ?? []).slice(0, 6),
      source: 'ai',
      generatedAt: new Date().toISOString(),
    };
  }

  private fallbackInsights(): InsightsResponse {
    return {
      score: 0,
      label: 'Getting Started',
      insights: [
        { priority: 'high', title: 'Complete Your Profile', subtitle: 'Profiles with a niche and rate card get 3x more invites', detail: 'Fill in your niche, set your rate card, and add at least 3 portfolio pieces. Brands filter by these fields — a blank profile is invisible to discovery.', impact: 'Est. 3x more brand invites', category: 'growth' },
        { priority: 'high', title: 'Connect Your Social Accounts', subtitle: 'Verified audience data builds brand trust', detail: 'Link your Instagram, YouTube, or TikTok accounts. Brands rely on verified follower counts and engagement metrics when shortlisting creators.', impact: 'Est. 2x higher acceptance rate', category: 'platform' },
        { priority: 'medium', title: 'Apply to Campaigns', subtitle: 'Creators who apply to 5+ campaigns/week land deals faster', detail: 'Browse the campaign marketplace and apply to campaigns that match your niche. A strong application message mentioning why you fit the brand makes a difference.', impact: 'Est. first deal in 2 weeks', category: 'monetization' },
        { priority: 'medium', title: 'Post Consistently', subtitle: 'Consistent creators grow 2.3x faster', detail: 'Aim for 4-5 posts per week across your primary platform. The algorithm rewards consistency, and brands look at recent posting frequency.', impact: 'Est. +8K followers/month', category: 'content' },
        { priority: 'low', title: 'Engage With Your Audience', subtitle: 'Replying to comments boosts engagement by 18%', detail: 'Spend 15 minutes after each post replying to comments. This signals to the algorithm that your content is generating conversation.', impact: 'Est. +1.2% engagement', category: 'engagement' },
        { priority: 'low', title: 'Track Your Growth', subtitle: 'Use the analytics dashboard to spot trends', detail: 'Check your Creator Performance dashboard weekly. Knowing which content types drive the most engagement helps you double down on what works.', impact: 'Data-driven decisions', category: 'growth' },
      ],
      source: 'fallback',
      generatedAt: new Date().toISOString(),
    };
  }
}
