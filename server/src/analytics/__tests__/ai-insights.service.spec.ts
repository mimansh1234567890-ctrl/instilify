import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { AIInsightsService } from '../ai-insights.service';

const mockPrisma = {
  user: {
    findUnique: jest.fn(),
  },
  campaignApplication: {
    findMany: jest.fn(),
  },
  transaction: {
    findMany: jest.fn(),
  },
  creatorSocialAccount: {
    findMany: jest.fn(),
  },
};

const mockRedis = {
  getCache: jest.fn(),
  setCache: jest.fn(),
};

const mockConfig = {
  get: jest.fn().mockReturnValue('mock-api-key'),
};

// Mock OpenAI
const mockOpenAICreate = jest.fn();
jest.mock('openai', () => {
  return {
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({
      chat: {
        completions: {
          create: mockOpenAICreate,
        },
      },
    })),
  };
});

describe('AIInsightsService', () => {
  let service: AIInsightsService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AIInsightsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();

    service = module.get<AIInsightsService>(AIInsightsService);
  });

  it('returns cached insights if available', async () => {
    mockRedis.getCache.mockResolvedValueOnce({
      score: 90,
      label: 'Excellent',
      insights: [],
      source: 'ai',
      generatedAt: '2026-01-01',
    });

    const result = await service.getInsights('user-1');

    expect(result.source).toBe('cache');
    expect(result.score).toBe(90);
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('returns fallback insights if creator profile is missing', async () => {
    mockRedis.getCache.mockResolvedValueOnce(null);
    mockPrisma.user.findUnique.mockResolvedValueOnce({ id: 'user-1', name: 'Test' }); // No creatorProfile
    mockPrisma.campaignApplication.findMany.mockResolvedValueOnce([]);
    mockPrisma.transaction.findMany.mockResolvedValueOnce([]);
    mockPrisma.creatorSocialAccount.findMany.mockResolvedValueOnce([]);

    const result = await service.getInsights('user-1');

    expect(result.source).toBe('fallback');
    expect(result.score).toBe(0);
    expect(result.insights.length).toBe(6);
  });

  it('generates new insights via AI when cache is empty', async () => {
    mockRedis.getCache.mockResolvedValueOnce(null);
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      name: 'Test Creator',
      creatorProfile: {
        niche: 'Tech',
        totalFollowers: 10000,
        avgEngagement: 4.5,
        ratePerPost: BigInt(500000), // 5000 INR
      },
    });
    mockPrisma.campaignApplication.findMany.mockResolvedValueOnce([
      { campaign: { niche: 'Software' }, status: 'COMPLETED' },
    ]);
    mockPrisma.transaction.findMany.mockResolvedValueOnce([
      { amount: BigInt(500000) },
    ]);
    mockPrisma.creatorSocialAccount.findMany.mockResolvedValueOnce([
      { platform: 'YOUTUBE', snapshots: [{ followers: 10000, mediaCount: 50 }] },
    ]);

    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{
        message: {
          content: JSON.stringify({
            score: 85,
            label: 'Great',
            insights: [
              { priority: 'high', title: 'Test', subtitle: 'Sub', detail: 'Det', impact: 'Imp', category: 'growth' }
            ],
          }),
        },
      }],
    });

    const result = await service.getInsights('user-1');

    expect(result.source).toBe('ai');
    expect(result.score).toBe(85);
    expect(result.insights[0].title).toBe('Test');
    expect(mockRedis.setCache).toHaveBeenCalledWith('ai-insights:user-1', expect.any(Object), 86400);
  });

  it('falls back if AI generation fails', async () => {
    mockRedis.getCache.mockResolvedValueOnce(null);
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      name: 'Test Creator',
      creatorProfile: { niche: 'Tech', totalFollowers: 1000, avgEngagement: 1.0, ratePerPost: BigInt(100) },
    });
    mockPrisma.campaignApplication.findMany.mockResolvedValueOnce([]);
    mockPrisma.transaction.findMany.mockResolvedValueOnce([]);
    mockPrisma.creatorSocialAccount.findMany.mockResolvedValueOnce([]);

    mockOpenAICreate.mockRejectedValueOnce(new Error('OpenAI API Error'));

    const result = await service.getInsights('user-1');

    expect(result.source).toBe('fallback');
    expect(result.score).toBe(0);
  });

  it('bypasses cache on refreshInsights', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      creatorProfile: { niche: 'Gaming', totalFollowers: 50000, avgEngagement: 5.0, ratePerPost: BigInt(1000000) },
    });
    mockPrisma.campaignApplication.findMany.mockResolvedValueOnce([]);
    mockPrisma.transaction.findMany.mockResolvedValueOnce([]);
    mockPrisma.creatorSocialAccount.findMany.mockResolvedValueOnce([]);

    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{
        message: {
          content: JSON.stringify({ score: 95, label: 'Excellent', insights: [] }),
        },
      }],
    });

    const result = await service.refreshInsights('user-1');

    expect(mockRedis.getCache).not.toHaveBeenCalled();
    expect(result.source).toBe('ai');
    expect(result.score).toBe(95);
    expect(mockRedis.setCache).toHaveBeenCalled();
  });
});
