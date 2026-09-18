import { createHash } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { SocialAccountStatus } from '@prisma/client';
import { audienceOf } from './audience';
import {
  DISCOVERABLE,
  PRIVACY_SELECT,
  SHOWS_AUDIENCE,
  SHOWS_RATES,
  showsAudience,
  visibleCreator,
} from './visibility';
import { SETTLED_ESCROW_STATUSES } from '../reviews/reputation.service';
import { ConfigService } from '@nestjs/config';
import { fromMinor, rupees } from '../common/money';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import OpenAI from 'openai';
import type { Prisma } from '@prisma/client';

/** Which column a `maxRate` filter is asking about. */
const RATE_COLUMN = {
  post: 'ratePerPost',
  story: 'ratePerStory',
  reel: 'ratePerReel',
  video: 'ratePerVideo',
} as const;
import { clampPage, clampTake } from '../common/pagination';

/**
 * The cache key for one AI match, over every input that changes the answer.
 *
 * It used to be the brief alone, base64'd and then **truncated to 50
 * characters** — about the first 37 bytes of the brief. Two problems, and both
 * served one brand the matches computed for another:
 *
 *   - `niche` and `maxResults` were not in the key at all, so the same brief
 *     filtered to "fashion" and to "fitness" shared an entry.
 *   - briefs sharing a prefix collided, and campaign briefs share prefixes
 *     constantly — "We are looking for creators to…" is most of 37 bytes
 *     before anything specific has been said.
 *
 * A SHA-256 over the delimited inputs is fixed-length, so nothing is truncated,
 * and the delimiter means `("ab", "c")` cannot collide with `("a", "bc")`.
 *
 * The cached value is a list of ids, and the read re-fetches them through
 * `DISCOVERABLE` and `PRIVACY_SELECT` — so a collision was never a privacy
 * leak. It was the wrong creators, presented to a brand as a match.
 */
export function aiMatchCacheKey(brief: string, niche: string | undefined, maxResults: number): string {
  const digest = createHash('sha256')
    .update(brief, 'utf8')
    .update('\u0000')
    .update(niche ?? '', 'utf8')
    .update('\u0000')
    .update(String(maxResults), 'utf8')
    .digest('hex');
  return `ai-match:${digest}`;
}

@Injectable()
export class DiscoverService {
  private readonly log = new Logger(DiscoverService.name);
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
    /** Which rate `maxRate` is about. Defaults to a feed post. */
    format?: 'post' | 'story' | 'reel' | 'video';
    /** What the brand has to spend, against the creator's own floor. */
    budget?: number;
    minEngagement?: number;
    minCompletionRate?: number;
    /** Matches either the city or the country, case-insensitively. */
    location?: string;
    language?: string;
    /** ISO date the brand needs the work done on. */
    availableOn?: string;
    platforms?: string[];
    verified?: boolean;
    page?: number;
    limit?: number;
  }) {
    const page = clampPage(filters.page);
    const limit = clampTake(filters.limit ?? 20);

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
    /*
     * A filter on a hidden number is an oracle, so it is refused rather than
     * answered.
     *
     * `visibility.ts` omits the audience and rate fields from a row that has
     * turned them off, and its comment scopes those two flags to "what a row
     * says once it does [appear]". Appearing is the other half. Filtering on
     * `totalFollowers` for a creator who hid their audience size means presence
     * in the result *is* the answer: raise the bound until they vanish and the
     * number is yours.
     *
     * So a creator who has hidden the figure is excluded from a search that
     * filters on it. That tells a brand the creator has hidden something, which
     * is not a secret — absence from a filtered search beside presence in an
     * unfiltered one says as much either way. The value is what stays private.
     */
    const gated: Prisma.UserWhereInput[] = [];

    if (filters.minFollowers) {
      where.totalFollowers = { gte: filters.minFollowers };
      gated.push(SHOWS_AUDIENCE);
    }
    if (filters.maxRate) {
      /*
       * A rate is per format, and a brand buying a reel is not helped by being
       * shown who is cheap on a feed post. The column defaults to the post rate
       * because that is what the parameter has always meant.
       */
      where[RATE_COLUMN[filters.format ?? 'post']] = { lte: BigInt(filters.maxRate) };
      gated.push(SHOWS_RATES);
    }

    /*
     * "What I have to spend", against the creator's own floor — the question a
     * brand actually starts from, and the one the profile has always been able
     * to answer. `minimumBudget` is a rate field, so it is gated like the rest.
     */
    if (filters.budget != null) {
      where.minimumBudget = { lte: BigInt(filters.budget) };
      gated.push(SHOWS_RATES);
    }

    if (filters.minEngagement != null) {
      where.avgEngagement = { gte: filters.minEngagement };
      gated.push(SHOWS_AUDIENCE);
    }

    /*
     * Earned rather than typed, so no privacy flag governs it: `completionRate`
     * is what this platform watched the creator do. It is the filter
     * `ranking-trust.spec.ts` exists to protect the spirit of — a brand can ask
     * for people who finish, and nobody can set that number about themselves.
     */
    if (filters.minCompletionRate != null) {
      where.completionRate = { gte: filters.minCompletionRate };
    }

    /*
     * Composed into an AND array rather than assigned, for the same reason the
     * `user` clause below is: two filters that each want an `OR` would
     * otherwise overwrite one another and quietly widen the search.
     */
    const profileAnd: Prisma.CreatorProfileWhereInput[] = [];

    if (filters.location) {
      const contains = { contains: filters.location, mode: 'insensitive' as const };
      profileAnd.push({ OR: [{ locationCity: contains }, { locationCountry: contains }] });
    }

    if (filters.language) {
      profileAnd.push({ languages: { has: filters.language } });
    }

    /*
     * Available on a given day, which is not the same as "available".
     *
     * A null bound is open at that end — a creator who set no start is free
     * now, and one who set no end has not said when they stop. Both columns are
     * nullable and most rows have neither.
     */
    if (filters.availableOn) {
      const on = new Date(filters.availableOn);
      profileAnd.push({
        available: true,
        AND: [
          { OR: [{ availableFrom: null }, { availableFrom: { lte: on } }] },
          { OR: [{ availableUntil: null }, { availableUntil: { gte: on } }] },
        ],
      });
    }

    if (profileAnd.length) where.AND = profileAnd;
    if (filters.verified) where.user = { ...where.user, verified: true };
    if (filters.platforms?.length) {
      where.platforms = { hasSome: filters.platforms };
    }

    /**
     * Creators who have turned off discoverability are not in these results.
     *
     * Composed under AND rather than as another `OR` key, because a text query
     * already puts an `OR` on `where.user` and a second one would replace it —
     * turning "matches the search" into "matches the search or is discoverable",
     * which returns everyone.
     *
     * The null branch is the default: a row exists only once someone has
     * changed a setting, so its absence has to mean discoverable.
     */
    where.user = {
      ...where.user,
      AND: [
        ...(Array.isArray(where.user?.AND) ? where.user.AND : []),
        DISCOVERABLE,
        ...gated,
      ],
    };

    const [creators, total] = await Promise.all([
      this.prisma.creatorProfile.findMany({
        where,
        include: {
          user: {
            select: {
              id: true, name: true, handle: true, avatarUrl: true, verified: true,
              ...PRIVACY_SELECT,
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
      /**
       * Verified Pro first, then reach.
       *
       * Both keys are earned. The badge comes from an invitation that ended in
       * a deal a brand funded and approved; `verifiedFollowers` is summed from
       * `PLATFORM_API` snapshots on connected accounts and written by
       * `SocialSyncService`.
       *
       * Neither is `totalFollowers`, which is in `EDITABLE_CREATOR_FIELDS` and
       * used to be the primary key here — the marketplace was ordered by a
       * number the ranked party types into a form, so the top of the list was
       * whoever was most willing to exaggerate. It is still *shown*, as
       * `audience.selfReported`; it no longer decides who a brand sees first.
       * `__tests__/ranking-trust.spec.ts` is what keeps that true.
       *
       * A boolean rather than a weight, deliberately. A numeric boost is a
       * knob nobody can explain to the creator it demoted; two tiers can be
       * stated in one sentence, and the response says which tier each creator
       * is in so a card can show the reason rather than implying one.
       */
        orderBy: [{ verifiedPro: 'desc' }, { verifiedFollowers: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.creatorProfile.count({ where }),
    ]);

    /*
     * Both figures, told apart.
     *
     * `totalFollowers` is typed into a form; a snapshot on a connected account
     * is reported by the platform. The response carried both and distinguished
     * them nowhere, so the card printed the self-reported one under FOLLOWERS
     * beside a tick that only means an email was confirmed at sign-up.
     *
     * `audienceOf` decides once, here, rather than in every caller — and it has
     * no fallback that quietly borrows the other number.
     */
    /**
     * Who has actually settled a deal, and who is simply new.
     *
     * `CreatorProfile.trustScore` defaults to 50 and `completionRate` to 100,
     * and this response spread both straight onto every card — so a creator who
     * had never worked was published to brands as an average one. That is a
     * claim about somebody the platform knows nothing about, and it is the
     * mistake `ReputationService` refuses to make on the profile screen while
     * discovery went on making it on the card next to it.
     *
     * One grouped query for the whole page rather than `forCreator` per row:
     * that is four queries each, eighty for a page of twenty, to answer a
     * yes/no. `SETTLED_ESCROW_STATUSES` is imported from the service that owns
     * the definition so the two cannot drift.
     */
    const rated = new Set(
      (
        await this.prisma.escrow.groupBy({
          by: ['creatorId'],
          where: {
            creatorId: { in: creators.map((c: any) => c.userId) },
            status: { in: [...SETTLED_ESCROW_STATUSES] },
          },
        })
      ).map((r) => r.creatorId),
    );

    const withAudience = creators.map((c: any) => ({
      ...visibleCreator(c),
      /*
       * Derived from the same numbers `showAudienceSize` governs, so it is
       * computed only when they may be shown. Pruning the columns and then
       * publishing the total assembled from them would say the quiet part
       * anyway.
       */
      ...(showsAudience(c)
        ? {
            audience: audienceOf({
              totalFollowers: c.totalFollowers,
              accounts: c.user?.socialAccounts,
            }),
          }
        : {}),
      /**
       * `false` means new, not bad. The card has to be able to tell those
       * apart, and it cannot do that from a number that is present either way.
       */
      rated: rated.has(c.userId),
      // Withheld rather than defaulted, exactly as `getCreatorScore` withholds
      // them: a score nobody earned is worse than no score.
      trustScore: rated.has(c.userId) ? c.trustScore : null,
      completionRate: rated.has(c.userId) ? c.completionRate : null,
    }));

    return { creators: withAudience, total, page, totalPages: Math.ceil(total / limit) };
  }

  /** AI-powered creator matching based on campaign brief. */
  async aiMatch(campaignBrief: string, niche?: string, maxResults = 10) {
    const cacheKey = aiMatchCacheKey(campaignBrief, niche, maxResults);
    const cached = await this.redis.getCache<string[]>(cacheKey);
    if (cached) {
      const creators = await this.prisma.creatorProfile.findMany({
        where: { userId: { in: cached }, user: DISCOVERABLE },
        include: {
          user: {
            select: { id: true, name: true, handle: true, avatarUrl: true, verified: true, ...PRIVACY_SELECT },
          },
        },
      });
      return { creators: creators.map(visibleCreator), source: 'cache' };
    }

    // Get all relevant creators
    /*
     * Discoverability is honoured here too. Ranking by a language model is
     * still a brand-facing list of creators, and this path used to build its
     * pool from every profile in the table — so a creator who had turned
     * discovery off stayed out of search and came back through the match
     * endpoint beside it.
     */
    const allCreators = await this.prisma.creatorProfile.findMany({
      where: {
        ...(niche ? { niche: { contains: niche, mode: 'insensitive' } } : {}),
        user: DISCOVERABLE,
      },
      include: {
        user: { select: { id: true, name: true, handle: true, verified: true, ...PRIVACY_SELECT } },
      },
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
      /*
       * `maxResults` is asked for in the prompt and enforced here.
       *
       * A model is asked for the top N; what comes back is whatever it decided
       * to return. The caller's limit was a suggestion, and a model that
       * answered with fifty indices handed the brand fifty. Deduplicated for
       * the same reason: a repeated index listed one creator twice.
       */
      const matched = [...new Set(indices)]
        .filter(i => i >= 1 && i <= allCreators.length)
        .slice(0, maxResults)
        .map(i => allCreators[i - 1]);

      // Cache for 5 minutes
      await this.redis.setCache(cacheKey, matched.map(c => c.userId), 300);

      return { creators: matched.map(visibleCreator), source: 'ai' };
    } catch (err) {
      this.log.error(`AI matching failed, falling back to engagement sort: ${err}`);
      const fallback = allCreators
        .sort((a, b) => b.avgEngagement - a.avgEngagement)
        .slice(0, maxResults);
      return { creators: fallback.map(visibleCreator), source: 'fallback' };
    }
  }

  /** Leaderboard logic */
  /**
   * A public ranking of named people, so every category asks permission first.
   *
   * `earnings` read every wallet in the table, ordered by lifetime total, and
   * printed the exact rupee figure beside a real name and handle. Nothing was
   * filtered — not discoverability, and certainly not consent, because no
   * setting existed that could have granted this. `showEarnings` is that
   * setting and it is off until a creator turns it on, so this board is empty
   * until someone opts in. Empty is the correct answer to a question nobody
   * has agreed to.
   *
   * The other three rank figures the creator already publishes, so
   * discoverability is the right bar — except `growth` and `engagement`, which
   * are the audience numbers `showAudienceSize` governs. A creator who hides
   * how big their following is should not be findable at number four on a
   * board that sorts by it.
   */
  async getLeaderboard(category: 'earnings' | 'engagement' | 'growth' | 'campaigns', limit = 10) {
    if (category === 'earnings') {
      const wallets = await this.prisma.wallet.findMany({
        where: {
          user: {
            role: 'CREATOR',
            AND: [DISCOVERABLE, { privacy: { showEarnings: true } }],
          },
        },
        orderBy: { totalEarned: 'desc' },
        take: limit,
        include: { user: { select: { id: true, name: true, handle: true, avatarUrl: true, role: true } } },
      });
      return wallets
        .filter(w => w.user.role === 'CREATOR')
        .map(w => ({
          userId: w.userId,
          name: w.user.name,
          handle: w.user.handle,
          avatarUrl: w.user.avatarUrl,
          // `rupees` and not a bare `toLocaleString()`: with no locale the
          // server formats in its own, which groups ₹12,34,567 as ₹1,234,567
          // for every reader of an India-first product.
          value: rupees(w.totalEarned),
          raw: Number(w.totalEarned),
        }));
    }

    let orderBy: any = { verifiedFollowers: 'desc' };
    if (category === 'engagement') orderBy = { avgEngagement: 'desc' };
    if (category === 'campaigns') orderBy = { trustScore: 'desc' };

    const creators = await this.prisma.creatorProfile.findMany({
      where: {
        user:
          category === 'campaigns'
            ? DISCOVERABLE
            : // `engagement` and `growth` both rank audience figures.
              { AND: [DISCOVERABLE, SHOWS_AUDIENCE] },
      },
      orderBy,
      take: limit,
      include: { user: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
    });

    return creators.map(c => {
      let value = '';
      let raw = 0;
      if (category === 'engagement') {
        value = `${c.avgEngagement.toFixed(1)}%`;
        raw = c.avgEngagement;
      } else if (category === 'growth') {
        value = `${(c.totalFollowers / 1000).toFixed(1)}K`;
        raw = c.totalFollowers;
      } else {
        value = `${c.trustScore} Trust Score`;
        raw = c.trustScore;
      }
      return {
        userId: c.userId,
        name: c.user.name,
        handle: c.user.handle,
        avatarUrl: c.user.avatarUrl,
        niche: c.niche,
        value,
        raw,
      };
    });
  }

  /**
   * Hashtag Analytics — real aggregation from Content and ContentOutcome.
   *
   * Counts Content items whose campaign title or description mentions the
   * hashtag, sums engagement (likes + comments + shares) from their outcomes,
   * and finds the top creators by follower count who participated.
   */
  async getHashtagAnalytics(hashtag: string) {
    // Count content items whose campaign mentions this hashtag
    const contentItems = await this.prisma.content.findMany({
      where: {
        campaign: {
          OR: [
            { title: { contains: hashtag.replace(/#/g, ''), mode: 'insensitive' } },
            { description: { contains: hashtag.replace(/#/g, ''), mode: 'insensitive' } },
          ],
        },
      },
      select: { id: true, creatorId: true },
    });

    const totalMentions = contentItems.length;

    // Get aggregate engagement from outcomes of those content items
    let avgEngagement = '0.0';
    if (totalMentions > 0) {
      const contentIds = contentItems.map(c => c.id);
      const outcomes = await this.prisma.contentOutcome.findMany({
        where: { contentId: { in: contentIds } },
        select: { views: true, likes: true, comments: true, shares: true },
      });

      if (outcomes.length > 0) {
        const totalEngagementActions = outcomes.reduce(
          (sum, o) => sum + Number(o.likes) + Number(o.comments) + Number(o.shares),
          0,
        );
        const totalViews = outcomes.reduce((sum, o) => sum + Number(o.views), 0);
        avgEngagement = totalViews > 0
          ? ((totalEngagementActions / totalViews) * 100).toFixed(1)
          : '0.0';
      }
    }

    // Top creators who produced content for campaigns mentioning this hashtag
    const creatorIds = [...new Set(contentItems.map(c => c.creatorId))];
    const topCreatorSelect = {
      take: 3,
      orderBy: { verifiedFollowers: 'desc' as const },
      include: {
        user: { select: { name: true, handle: true, avatarUrl: true, ...PRIVACY_SELECT } },
      },
    };
    const topCreators = (
      creatorIds.length > 0
        ? await this.prisma.creatorProfile.findMany({
            where: { userId: { in: creatorIds }, user: DISCOVERABLE },
            ...topCreatorSelect,
          })
        : await this.prisma.creatorProfile.findMany({
            where: { user: DISCOVERABLE },
            ...topCreatorSelect,
          })
    ).map(visibleCreator);

    // Count recent publications (last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const recentPosts = totalMentions > 0
      ? await this.prisma.contentPublication.count({
          where: {
            contentId: { in: contentItems.map(c => c.id) },
            publishedAt: { gte: thirtyDaysAgo },
          },
        })
      : 0;

    return {
      hashtag,
      totalMentions,
      avgEngagement,
      topCreators,
      recentPosts,
    };
  }

  /** Collab suggestions: Creators in the same niche with similar follower counts */
  async getCollabSuggestions(userId: string) {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      select: { niche: true, totalFollowers: true }
    });

    if (!profile) return [];

    const min = Math.floor(profile.totalFollowers * 0.7);
    const max = Math.floor(profile.totalFollowers * 1.5);

    const creators = await this.prisma.creatorProfile.findMany({
      where: {
        userId: { not: userId },
        niche: profile.niche,
        totalFollowers: { gte: min, lte: max },
        /*
         * Matched on audience size, so a creator who hid theirs is not matched.
         *
         * Weaker than the search oracle — the band is derived from the caller's
         * own follower count, so they cannot walk it — but a suggestion here
         * still says the hidden figure sits between 0.7 and 1.5 times the
         * caller's. Same rule: hide the number and it stops being searched on.
         */
        user: { AND: [DISCOVERABLE, SHOWS_AUDIENCE] },
      },
      take: 5,
      include: {
        user: { select: { id: true, name: true, handle: true, avatarUrl: true, ...PRIVACY_SELECT } },
      },
      orderBy: { verifiedFollowers: 'desc' }
    });

    return creators.map(c => {
      const diff = Math.abs(c.totalFollowers - profile.totalFollowers);
      const percentDiff = profile.totalFollowers ? diff / profile.totalFollowers : 0;
      const matchScore = Math.max(70, Math.floor(100 - (percentDiff * 100)));
      /*
       * `matchScore` is computed from follower counts and then published, which
       * is fine — it says how close two creators are, not how big either is.
       * The counts it was computed from go if the creator hides them.
       */
      return { ...visibleCreator(c), matchScore };
    });
  }

  /** Aggregates total reach/followers by platform across all creators */
  /**
   * How many creators are on each platform.
   *
   * This read every row of CreatorSocialAccount into memory to count them in
   * JavaScript — its own comment said "in a real scenario we'd use groupBy".
   * At a hundred thousand creators across several platforms that is hundreds
   * of thousands of rows crossing the wire to produce half a dozen numbers.
   *
   * Only connected accounts count. A disconnected or token-expired account is
   * not a creator on that platform, and including them inflated every figure
   * on the screen this feeds.
   */
  async getPlatformBreakdown() {
    const rows = await this.prisma.creatorSocialAccount.groupBy({
      by: ['platform'],
      where: { status: SocialAccountStatus.CONNECTED },
      _count: { _all: true },
    });
  
    return rows
      .map((r) => ({ platform: r.platform, activeCreators: r._count._all }))
      .sort((a, b) => b.activeCreators - a.activeCreators);
  }
}

