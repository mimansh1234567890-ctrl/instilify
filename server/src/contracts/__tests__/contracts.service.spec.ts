import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ContractStatus } from '@prisma/client';

import { canTransition } from '../contract-state';
import { ContractsService } from '../contracts.service';

/**
 * A contract decides who owes whom, so the parts that matter are: who may do
 * what, which states may follow which, and whether the text can change under
 * someone after they have accepted it.
 */

const BRAND = 'brand-1';
const CREATOR = 'creator-1';
const STRANGER = 'stranger-1';

const base = {
  id: 'ct-1',
  brandId: BRAND,
  creatorId: CREATOR,
  title: 'Reel campaign',
  content: 'Deliver 3 reels.',
  totalAmount: 5000000n,
  // Annotated, or TypeScript infers the literal "DRAFT" and every
  // override below becomes a type error.
  status: ContractStatus.DRAFT as ContractStatus,
  brandSignedAt: null as Date | null,
  creatorSignedAt: null as Date | null,
  startDate: null as Date | null,
};

function makeService(contract: Partial<typeof base> | null = base) {
  const row = contract ? { ...base, ...contract } : null;
  const audit = { record: jest.fn().mockResolvedValue(undefined), recordIn: jest.fn().mockResolvedValue(undefined), history: jest.fn().mockResolvedValue([]) };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    contract: {
      findUnique: jest.fn().mockResolvedValue(row),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...row, ...data })),
    },
    auditLog: { create: jest.fn() },
  };
  const prisma = {
    contract: {
      findUnique: jest.fn().mockResolvedValue(row),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'ct-new', ...data })),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...row, ...data })),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ id: CREATOR }) },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };
  return { service: new ContractsService(prisma as never, audit as never), prisma, tx, audit };
}

const draft = { creatorId: CREATOR, title: 'Reel campaign', content: 'Deliver 3 reels.', totalAmount: 5000000 };

describe('create', () => {
  it('takes the brand from the session, not the request body', async () => {
    const { service, prisma } = makeService();
    await service.create(BRAND, { ...draft, brandId: 'someone-else' } as never);
    expect(prisma.contract.create.mock.calls[0][0].data.brandId).toBe(BRAND);
  });

  it('stores the total as BigInt paise', async () => {
    const { service, prisma } = makeService();
    await service.create(BRAND, draft);
    expect(prisma.contract.create.mock.calls[0][0].data.totalAmount).toBe(5000000n);
  });

  it('refuses a total in rupees', async () => {
    const { service } = makeService();
    await expect(service.create(BRAND, { ...draft, totalAmount: 50000.5 })).rejects.toThrow('paise');
  });

  it('refuses a contract with yourself', async () => {
    const { service } = makeService();
    await expect(service.create(BRAND, { ...draft, creatorId: BRAND })).rejects.toThrow('yourself');
  });

  it('refuses an end date before the start date', async () => {
    const { service } = makeService();
    await expect(
      service.create(BRAND, { ...draft, startDate: '2026-06-01', endDate: '2026-05-01' }),
    ).rejects.toThrow('end date');
  });
});

describe('access', () => {
  it('lets either party read it', async () => {
    const { service } = makeService();
    await expect(service.findById('ct-1', BRAND)).resolves.toBeTruthy();
    await expect(service.findById('ct-1', CREATOR)).resolves.toBeTruthy();
  });

  it('tells a non-party the contract does not exist, rather than that they may not see it', async () => {
    // 403 would answer "does this id name a real contract" — which, against a
    // competitor's id, also answers "who is contracting with whom".
    const { service } = makeService();
    await expect(service.findById('ct-1', STRANGER)).rejects.toThrow(NotFoundException);
    await expect(service.findById('ct-1', STRANGER)).rejects.toThrow('Contract not found');
  });

  it('scopes the list to contracts the caller is party to', async () => {
    const { service, prisma } = makeService();
    await service.findAll(CREATOR);
    expect(prisma.contract.findMany.mock.calls[0][0].where.OR).toEqual([
      { brandId: CREATOR }, { creatorId: CREATOR },
    ]);
  });
});

describe('update', () => {
  it('refuses to edit anything past draft', async () => {
    // The whole point: the other party accepted a specific document.
    const { service } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await expect(service.update('ct-1', BRAND, { content: 'Deliver 30 reels.' })).rejects.toThrow('draft');
  });

  it('refuses an edit from the other party', async () => {
    const { service } = makeService();
    await expect(service.update('ct-1', CREATOR, { title: 'x' })).rejects.toThrow(ForbiddenException);
  });

  it('does not let a stranger learn the contract exists by trying to edit it', async () => {
    // The draft check used to run first, so editing someone else's signed
    // contract answered "it exists, and it is past draft" — a status probe
    // for anyone holding an id.
    const { service } = makeService({ status: ContractStatus.SIGNED });
    await expect(service.update('ct-1', STRANGER, { title: 'x' })).rejects.toThrow('Contract not found');
  });

  it('does not let a stranger probe a draft either', async () => {
    const { service } = makeService({ status: ContractStatus.DRAFT });
    await expect(service.update('ct-1', STRANGER, { title: 'x' })).rejects.toThrow(NotFoundException);
  });
});

describe('accept', () => {
  it('locks the row so two simultaneous acceptances cannot both miss the other', async () => {
    const { service, tx } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await service.accept('ct-1', BRAND);
    expect(tx.$queryRaw).toHaveBeenCalled();
  });

  it('records the first acceptance without signing the contract', async () => {
    const { service, tx } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    const out = await service.accept('ct-1', BRAND);
    expect(tx.contract.update.mock.calls[0][0].data.brandSignedAt).toBeInstanceOf(Date);
    expect(out.status).toBe(ContractStatus.PENDING_SIGNATURE);
  });

  it('signs it once both parties have accepted', async () => {
    const { service, tx } = makeService({
      status: ContractStatus.PENDING_SIGNATURE,
      brandSignedAt: new Date('2026-01-01'),
    });
    await service.accept('ct-1', CREATOR);
    expect(tx.contract.update.mock.calls[0][0].data.status).toBe(ContractStatus.SIGNED);
  });

  it('refuses a second acceptance from the same party', async () => {
    const { service } = makeService({
      status: ContractStatus.PENDING_SIGNATURE,
      brandSignedAt: new Date(),
    });
    await expect(service.accept('ct-1', BRAND)).rejects.toThrow('already accepted');
  });

  it('refuses acceptance from someone who is not a party', async () => {
    const { service } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await expect(service.accept('ct-1', STRANGER)).rejects.toThrow(NotFoundException);
  });

  it('refuses acceptance of a draft that was never sent', async () => {
    const { service } = makeService({ status: ContractStatus.DRAFT });
    await expect(service.accept('ct-1', CREATOR)).rejects.toThrow('not awaiting acceptance');
  });

  it('writes the audit row in the same transaction as the change', async () => {
    // Either both happen or neither: a state change nobody can attribute is
    // worse than no record at all.
    const { service, audit, tx } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await service.accept('ct-1', BRAND);
    expect(audit.recordIn).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'contract.accepted' }));
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('transition', () => {
  it('refuses a status that cannot follow the current one', async () => {
    const { service } = makeService({ status: ContractStatus.DRAFT });
    await expect(service.transition('ct-1', BRAND, ContractStatus.COMPLETED)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses to set SIGNED directly', async () => {
    // Otherwise the two-party acceptance rule is one API call away from being
    // bypassed entirely.
    const { service } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await expect(service.transition('ct-1', BRAND, ContractStatus.SIGNED)).rejects.toThrow(
      'both parties accept',
    );
  });

  it('activates a signed contract and dates it', async () => {
    const { service, tx } = makeService({ status: ContractStatus.SIGNED });
    await service.transition('ct-1', BRAND, ContractStatus.ACTIVE);
    expect(tx.contract.update.mock.calls[0][0].data.startDate).toBeInstanceOf(Date);
  });

  it('refuses a transition out of a terminal state', async () => {
    const { service } = makeService({ status: ContractStatus.COMPLETED });
    await expect(service.transition('ct-1', BRAND, ContractStatus.ACTIVE)).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('the state machine itself', () => {
  it('allows the ordinary path through a contract', () => {
    expect(canTransition(ContractStatus.DRAFT, ContractStatus.PENDING_SIGNATURE)).toBe(true);
    expect(canTransition(ContractStatus.SIGNED, ContractStatus.ACTIVE)).toBe(true);
    expect(canTransition(ContractStatus.ACTIVE, ContractStatus.COMPLETED)).toBe(true);
  });

  it('treats COMPLETED and TERMINATED as final', () => {
    for (const to of Object.values(ContractStatus)) {
      expect(canTransition(ContractStatus.COMPLETED, to)).toBe(false);
      expect(canTransition(ContractStatus.TERMINATED, to)).toBe(false);
    }
  });

  it('lets a dispute return to where it interrupted', () => {
    expect(canTransition(ContractStatus.DISPUTED, ContractStatus.ACTIVE)).toBe(true);
    expect(canTransition(ContractStatus.DISPUTED, ContractStatus.COMPLETED)).toBe(true);
  });

  it('never lets a contract skip acceptance', () => {
    expect(canTransition(ContractStatus.DRAFT, ContractStatus.ACTIVE)).toBe(false);
    expect(canTransition(ContractStatus.DRAFT, ContractStatus.SIGNED)).toBe(false);
  });
});
