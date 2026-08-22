import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { AIAssistantService } from '../ai-assistant.service';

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

describe('AIAssistantService', () => {
  let service: AIAssistantService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AIAssistantService,
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();

    service = module.get<AIAssistantService>(AIAssistantService);
  });

  it('chats with the assistant successfully', async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{
        message: {
          content: 'Hello, I am Instilify AI.',
        },
      }],
    });

    const result = await service.chat({
      messages: [
        { role: 'user', content: 'Who are you?' }
      ]
    });

    expect(result).toBe('Hello, I am Instilify AI.');
    expect(mockOpenAICreate).toHaveBeenCalledWith(expect.objectContaining({
      model: 'gpt-4o-mini',
      messages: expect.arrayContaining([
        expect.objectContaining({ role: 'system', content: expect.stringContaining('Instilify AI') }),
        expect.objectContaining({ role: 'user', content: 'Who are you?' })
      ])
    }));
  });

  it('truncates context window to the last 10 messages', async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{ message: { content: 'Response' } }],
    });

    const messages = Array.from({ length: 15 }, (_, i) => ({
      role: 'user' as const,
      content: `Message ${i}`,
    }));

    await service.chat({ messages });

    // 1 system prompt + 10 recent messages = 11 total messages
    const callArgs = mockOpenAICreate.mock.calls[0][0];
    expect(callArgs.messages).toHaveLength(11);
    expect(callArgs.messages[1].content).toBe('Message 5'); // The 6th message is index 5
    expect(callArgs.messages[10].content).toBe('Message 14');
  });

  it('returns fallback string on OpenAI error', async () => {
    mockOpenAICreate.mockRejectedValueOnce(new Error('OpenAI API Down'));

    const result = await service.chat({
      messages: [{ role: 'user', content: 'Broken prompt' }]
    });

    expect(result).toContain('experiencing high traffic');
  });
});
