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
      "subtitle": "<one line, why this matters>",
      "detail": "<2-3 sentences. Cite only figures given above; never invent one>",
      "impact": "<what changes if they do it, in words, not a projected number>",
      "category": "content"|"growth"|"monetization"|"engagement"|"platform"
    }
  ]
}

Rules:
- Provide exactly 6 insights: 2 high, 2 medium, 2 low priority
- Be specific — reference actual numbers from the profile
- Use ONLY the figures listed above. Do not estimate, project or invent a
  number, a multiplier, a percentage or a timeframe — no "3x more invites",
  no "+15K followers/month", no "first deal in 2 weeks". This is shown to the
  creator as insight about their own account, and a number they cannot check
  is worse than no number.
- If a figure above is zero or missing, say what is missing rather than
  guessing what it would be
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
        /**
         * Advice, without the invented arithmetic.
         *
         * These carried multipliers presented as measurements — 3x more
         * invites, 2x higher acceptance, 2.3x faster growth, +8K followers a
         * month, an 18% engagement boost, a first deal in two weeks. Nothing
         * measured any of them. They rendered under "Powered by Instilify AI",
         * which is what made them read as derived from the reader's own
         * account rather than as a slogan.
         *
         * The advice was always the useful part, and it survives being stated
         * as a reason instead of a statistic.
         */
        /* Was "Fill in your niche, set your rate card, and add at least 3
           portfolio pieces". Two of those three cannot be done: /profile/rate-card
           and /profile/portfolio are hardcoded empty stubs with no write route
           and, in the rate card's case, no table to write to. Telling a creator
           their profile is invisible until they do something the product does
           not let them do is worse than saying nothing. Niche and category are
           real: profile-setup writes them and discover filters on them. */
        { priority: 'high', title: 'Complete Your Profile', subtitle: 'Brands filter by niche and category', detail: 'Set your niche and category in your profile. Discovery filters on both, so a creator with neither does not appear once a brand narrows its search.', impact: 'Discoverable in search', category: 'growth' },
        { priority: 'high', title: 'Connect Your Social Accounts', subtitle: 'Verified numbers instead of stated ones', detail: 'Link your Instagram, YouTube, or TikTok accounts. Brands rely on verified follower counts and engagement metrics when shortlisting creators, and Instilify can only show what it can check.', impact: 'Your reach, verified', category: 'platform' },
        { priority: 'medium', title: 'Apply to Campaigns', subtitle: 'Applications are how work starts here', detail: 'Browse the campaign marketplace and apply to campaigns that match your niche. A strong application message mentioning why you fit the brand makes a difference.', impact: 'Open campaigns are listed now', category: 'monetization' },
        { priority: 'medium', title: 'Post Consistently', subtitle: 'Recent activity is what brands look at', detail: 'Aim for a steady rhythm on your primary platform. Brands look at recent posting frequency when they shortlist, and a quiet month is hard to read.', impact: 'Judged on your last month', category: 'content' },
        { priority: 'low', title: 'Engage With Your Audience', subtitle: 'Replies are visible to brands too', detail: 'Spend a few minutes after each post replying to comments. A thread with conversation in it reads differently from one without.', impact: 'Shows an audience, not a number', category: 'engagement' },
        { priority: 'low', title: 'Track Your Growth', subtitle: 'Growth needs at least two readings', detail: 'Check your growth screen once accounts are connected. Instilify records follower counts over time, and the difference between two of them is the only growth it can honestly show.', impact: 'Measured, not estimated', category: 'growth' },
      ],
      source: 'fallback',
      generatedAt: new Date().toISOString(),
    };
  }
}
