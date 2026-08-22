import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { AICaptionGeneratorService } from '../ai-caption-generator.service';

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

describe('AICaptionGeneratorService', () => {
  let service: AICaptionGeneratorService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AICaptionGeneratorService,
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();

    service = module.get<AICaptionGeneratorService>(AICaptionGeneratorService);
  });

  it('generates captions successfully', async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{
        message: {
          content: JSON.stringify({
            captions: ['Caption 1', 'Caption 2', 'Caption 3'],
          }),
        },
      }],
    });

    const result = await service.generateCaptions({
      prompt: 'A summer workout',
      tone: 'casual',
      platform: 'instagram'
    });

    expect(result).toHaveLength(3);
    expect(result[0]).toBe('Caption 1');
    expect(mockOpenAICreate).toHaveBeenCalledWith(expect.objectContaining({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
    }));
  });

  it('returns fallback data on OpenAI error', async () => {
    mockOpenAICreate.mockRejectedValueOnce(new Error('OpenAI API Down'));

    const result = await service.generateCaptions({
      prompt: 'Broken prompt',
      tone: 'casual',
      platform: 'instagram'
    });

    expect(result).toHaveLength(3);
    expect(result[0]).toContain('Here\'s a great post about: Broken prompt');
  });

  it('returns fallback data on malformed JSON response', async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{
        message: {
          content: JSON.stringify({ wrongKey: [] }), // Missing "captions" array
        },
      }],
    });

    const result = await service.generateCaptions({
      prompt: 'Malformed prompt',
      tone: 'casual',
      platform: 'instagram'
    });

    expect(result).toHaveLength(3);
    expect(result[0]).toContain('Here\'s a great post about: Malformed prompt');
  });
});
