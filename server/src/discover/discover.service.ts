import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fromMinor } from '../common/money';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import OpenAI from 'openai';

@Injectable()
export class DiscoverService {
  private openai: OpenAI;

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private config: ConfigService,
  ) {
    this.openai = new OpenAI({ apiKey: config.get('OPENAI_API_KEY', '') });
  }

  /** Search creators with filters. */
  async searchCreators(filters: {
    query?: string;
    niche?: string;
    category?: string;
    minFollowers?: number;
    maxRate?: number;
    platforms?: string[];
    verified?: boolean;
    page?: number;
    limit?: number;
  }) {
    const page = filters.page || 1;
    const limit = filters.limit || 20;

    const where: any = {};

    if (filters.query) {
      where.user = {
        OR: [
          { name: { contains: filters.query, mode: 'insensitive' } },
          { handle: { contains: filters.query, mode: 'insensitive' } },
        ],
      };
    }
    if (filters.niche) where.niche = { contains: filters.niche, mode: 'insensitive' };
    if (filters.category) where.category = filters.category;
    if (filters.minFollowers) where.totalFollowers = { gte: filters.minFollowers };
    if (filters.maxRate) where.ratePerPost = { lte: filters.maxRate };
    if (filters.verified) where.user = { ...where.user, verified: true };
    if (filters.platforms?.length) {
      where.platforms = { hasSome: filters.platforms };
    }

    const [creators, total] = await Promise.all([
      this.prisma.creatorProfile.findMany({
        where,
        include: {
          user: {
            select: {
              id: true, name: true, handle: true, avatarUrl: true, verified: true,
              socialAccounts: {
                where: { status: 'CONNECTED' },
                select: {
                  platform: true,
                  username: true,
                  lastSyncedAt: true,
                  snapshots: {
                    orderBy: { fetchedAt: 'desc' },
                    take: 1,
                    select: { followers: true, mediaCount: true, totalViews: true, fetchedAt: true, source: true },
                  },
                },
              },
            },
          },
        },
        orderBy: { totalFollowers: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.creatorProfile.count({ where }),
    ]);

    return { creators, total, page, totalPages: Math.ceil(total / limit) };
  }

  /** AI-powered creator matching based on campaign brief. */
  async aiMatch(campaignBrief: string, niche?: string, maxResults = 10) {
    const cacheKey = `ai-match:${Buffer.from(campaignBrief).toString('base64').slice(0, 50)}`;
    const cached = await this.redis.getCache<string[]>(cacheKey);
    if (cached) {
      const creators = await this.prisma.creatorProfile.findMany({
        where: { userId: { in: cached } },
        include: { user: { select: { id: true, name: true, handle: true, avatarUrl: true, verified: true } } },
      });
      return { creators, source: 'cache' };
    }

    // Get all relevant creators
    const allCreators = await this.prisma.creatorProfile.findMany({
      where: niche ? { niche: { contains: niche, mode: 'insensitive' } } : {},
      include: { user: { select: { id: true, name: true, handle: true, verified: true } } },
      take: 100,
    });

    if (allCreators.length === 0) return { creators: [], source: 'empty' };

    // Use OpenAI to rank creators
    const creatorsText = allCreators.map((c, i) =>
      `${i + 1}. ${c.user.name} (@${c.user.handle}) — ${c.niche}, ${c.totalFollowers} followers, ${c.avgEngagement}% engagement, ₹${fromMinor(c.ratePerPost)}/post`
    ).join('\n');

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: 'You are a creator-brand matching engine. Given a campaign brief, rank creators by relevance. Return ONLY a JSON array of creator numbers (1-indexed), ordered by best match. Example: [3, 1, 7, 5]',
          },
          {
            role: 'user',
            content: `Campaign Brief:\n${campaignBrief}\n\nAvailable Creators:\n${creatorsText}\n\nReturn top ${maxResults} matches as JSON array of numbers.`,
          },
        ],
        temperature: 0.3,
        max_tokens: 200,
      });

      const content = response.choices[0]?.message?.content || '[]';
      const indices: number[] = JSON.parse(content);
      const matched = indices
        .filter(i => i >= 1 && i <= allCreators.length)
        .map(i => allCreators[i - 1]);

      // Cache for 5 minutes
      await this.redis.setCache(cacheKey, matched.map(c => c.userId), 300);

      return { creators: matched, source: 'ai' };
    } catch (err) {
      console.error('AI matching failed, falling back to engagement sort:', err);
      const fallback = allCreators
        .sort((a, b) => b.avgEngagement - a.avgEngagement)
        .slice(0, maxResults);
      return { creators: fallback, source: 'fallback' };
    }
  }
}
