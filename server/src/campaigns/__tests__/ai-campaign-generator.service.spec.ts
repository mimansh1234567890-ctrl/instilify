import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { AICampaignGeneratorService } from '../ai-campaign-generator.service';

const mockConfig = {
  get: jest.fn().mockReturnValue('mock-api-key'),
};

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

describe('AICampaignGeneratorService', () => {
  let service: AICampaignGeneratorService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AICampaignGeneratorService,
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();

    service = module.get<AICampaignGeneratorService>(AICampaignGeneratorService);
  });

  it('generates a campaign successfully', async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{
        message: {
          content: JSON.stringify({
            name: 'Test Campaign',
            budget: '₹50,000',
            timeline: '2 weeks',
            platforms: ['Instagram'],
            targetAudience: 'Teens',
            deliverables: ['1x Story'],
            talkingPoints: ['Buy this'],
          }),
        },
      }],
    });

    const result = await service.generateCampaign('A cool campaign');

    expect(result.name).toBe('Test Campaign');
    expect(result.budget).toBe('₹50,000');
    expect(result.platforms).toContain('Instagram');
    expect(mockOpenAICreate).toHaveBeenCalledWith(expect.objectContaining({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
    }));
  });

  it('returns fallback data on OpenAI error', async () => {
    mockOpenAICreate.mockRejectedValueOnce(new Error('OpenAI API Down'));

    const result = await service.generateCampaign('Broken campaign');

    expect(result.name).toBe('Draft Campaign');
    expect(result.platforms).toContain('Instagram');
    expect(result.platforms).toContain('YouTube');
  });
});
