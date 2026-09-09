import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { ContractTemplatesService } from '../templates.service';

/**
 * A template is a form of words that ends up inside a legal agreement, so the
 * parts worth pinning are: who can see whose, what happens to a contract when
 * the template behind it changes, and whether a placeholder can survive into a
 * document somebody is about to accept.
 */

const ORG = 'org-1';
const OTHER_ORG = 'org-2';
const USER = 'brand-1';

function svc(overrides: Record<string, any> = {}) {
  const prisma: any = {
    user: { findUnique: jest.fn().mockResolvedValue({ orgId: ORG }) },
    contractTemplate: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      create: jest.fn(async ({ data }: any) => ({ id: 'tpl-new', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'tpl-1', ...data })),
      delete: jest.fn().mockResolvedValue({}),
      ...overrides.contractTemplate,
    },
    ...overrides,
  };
  return { s: new ContractTemplatesService(prisma), prisma };
}

const mine = {
  id: 'tpl-1',
  orgId: ORG,
  isDefault: false,
  name: 'Standard reel',
  description: '',
  category: 'general',
  usageCount: 3,
  content: 'The creator delivers {{deliverable}} for {{fee}} by {{due_date}}.',
  variables: [
    { key: 'deliverable', label: 'Deliverable', type: 'text', required: true },
    { key: 'fee', label: 'Fee', type: 'number', required: true },
    { key: 'due_date', label: 'Due date', type: 'date', required: false },
  ],
};

describe('reading the body, not the declared list', () => {
  it('finds every placeholder the content actually uses', () => {
    expect(ContractTemplatesService.tokensIn(mine.content)).toEqual([
      'deliverable',
      'fee',
      'due_date',
    ]);
  });

  it('tolerates whitespace inside the braces', () => {
    expect(ContractTemplatesService.tokensIn('pay {{ fee }} now')).toEqual(['fee']);
  });

  it('does not treat a single brace as a placeholder', () => {
    expect(ContractTemplatesService.tokensIn('costs {fee} rupees')).toEqual([]);
  });

  it('reports each placeholder once however often it appears', () => {
    expect(ContractTemplatesService.tokensIn('{{fee}} then {{fee}}')).toEqual(['fee']);
  });
});

describe('who can see what', () => {
  it('refuses another organisation’s template as if it were not there', async () => {
    const { s } = svc({
      contractTemplate: { findUnique: jest.fn().mockResolvedValue({ ...mine, orgId: OTHER_ORG }) },
    });
    // Not Forbidden: confirming a template exists is itself a leak about
    // another organisation's contracts.
    await expect(s.get(USER, 'tpl-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('allows a platform default to anybody', async () => {
    const { s } = svc({
      contractTemplate: {
        findUnique: jest.fn().mockResolvedValue({ ...mine, orgId: null, isDefault: true }),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ orgId: null }) },
    });
    await expect(s.get(USER, 'tpl-1')).resolves.toMatchObject({ isDefault: true });
  });

  it('will not let a brand outside an organisation create one', async () => {
    const { s } = svc({ user: { findUnique: jest.fn().mockResolvedValue({ orgId: null }) } });
    await expect(
      s.create(USER, { name: 'x', content: 'y' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('will not let anyone edit a platform default', async () => {
    const { s } = svc({
      contractTemplate: {
        findUnique: jest.fn().mockResolvedValue({ ...mine, orgId: null, isDefault: true }),
      },
    });
    await expect(s.update(USER, 'tpl-1', { name: 'mine now' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe('rendering', () => {
  it('substitutes every placeholder', async () => {
    const { s } = svc({ contractTemplate: { findUnique: jest.fn().mockResolvedValue(mine) } });
    const { content } = await s.render(USER, 'tpl-1', {
      deliverable: '3 reels',
      fee: 60000,
      due_date: '12 Sep 2026',
    });
    expect(content).toBe('The creator delivers 3 reels for 60000 by 12 Sep 2026.');
  });

  it('names every missing required field at once, not the first', async () => {
    const { s } = svc({ contractTemplate: { findUnique: jest.fn().mockResolvedValue(mine) } });
    // A form that reveals one missing field per submit is a form people abandon.
    await expect(s.render(USER, 'tpl-1', {})).rejects.toThrow(/Deliverable, Fee/);
  });

  it('treats blank and whitespace as missing', async () => {
    const { s } = svc({ contractTemplate: { findUnique: jest.fn().mockResolvedValue(mine) } });
    await expect(
      s.render(USER, 'tpl-1', { deliverable: '   ', fee: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('leaves no placeholder behind when an optional one is unfilled', async () => {
    const { s } = svc({ contractTemplate: { findUnique: jest.fn().mockResolvedValue(mine) } });
    const { content } = await s.render(USER, 'tpl-1', { deliverable: '3 reels', fee: 60000 });
    // `{{due_date}}` surviving into a document a party is asked to accept is
    // worse than an empty gap: it reads as a bug in a legal agreement.
    expect(content).not.toMatch(/\{\{/);
  });

  it('does not re-scan a substituted value for further placeholders', async () => {
    const { s } = svc({ contractTemplate: { findUnique: jest.fn().mockResolvedValue(mine) } });
    const { content } = await s.render(USER, 'tpl-1', {
      deliverable: '{{fee}}',
      fee: 500,
    });
    // One pass. A value that looks like a token stays literal.
    expect(content).toBe('The creator delivers {{fee}} for 500 by .');
  });
});

describe('usage', () => {
  it('counts a use', async () => {
    const { s, prisma } = svc();
    await s.countUse('tpl-1');
    expect(prisma.contractTemplate.update).toHaveBeenCalledWith({
      where: { id: 'tpl-1' },
      data: { usageCount: { increment: 1 } },
    });
  });

  it('never fails a contract because the template it came from is gone', async () => {
    const { s } = svc({
      contractTemplate: { update: jest.fn().mockRejectedValue(new Error('no such row')) },
    });
    // The contract's own copy of the body is what matters; the counter is not
    // worth failing a draft over.
    await expect(s.countUse('deleted')).resolves.toBeUndefined();
  });
});
