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
  currency: 'INR',
  terms: {},
  expiresAt: null as Date | null,
  termsHash: null as string | null,
  viewedByBrandAt: null as Date | null,
  viewedByCreatorAt: null as Date | null,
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
  campaignId: 'camp-1' as string | null,
};

function makeService(
  contract: Partial<typeof base> | null = base,
  opts: {
    /** The campaign the contract points at, as the DB has it. */
    campaign?: { brandId: string } | null;
    /** A price the two sides accepted, if an offer was agreed. */
    agreedAmount?: bigint | null;
    /** False for a template belonging to another organisation. */
    templateVisible?: boolean;
    /** Money still held against this deal, which blocks termination. */
    liveEscrow?: { id: string } | null;
  } = {},
) {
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
      // Recording a first view is conditional, so it goes through updateMany.
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...row, ...data })),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ id: CREATOR }) },
    // Terminating a signed contract with money still held against it is
    // refused, so the escrow lookup has to exist.
    escrow: { findFirst: jest.fn().mockResolvedValue(opts.liveEscrow ?? null) },
    campaign: {
      findUnique: jest
        .fn()
        .mockResolvedValue(opts.campaign === undefined ? { brandId: BRAND } : opts.campaign),
    },
    campaignApplication: {
      findFirst: jest.fn().mockResolvedValue(
        opts.agreedAmount === undefined ? null : { agreedAmount: opts.agreedAmount },
      ),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };
  // Deadlines are booked at the domain boundary; the worker is separate.
  const tasks = { schedule: jest.fn().mockResolvedValue(null) };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined) };
  /*
   * `get` carries the template visibility rule and throws NotFound for one this
   * brand may not see, so it stands in for the real service here. A stub that
   * always resolved would let a foreign template through and prove nothing.
   */
  const templates = {
    countUse: jest.fn(),
    get: jest.fn(async (_userId: string, id: string) => {
      if (opts.templateVisible === false) throw new NotFoundException('That template does not exist');
      return { id };
    }),
  };
  return {
    service: new ContractsService(prisma as never, audit as never, tasks as never, notifier as never, templates as never),
    prisma, tx, audit, notifier, templates,
  };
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

/**
 * A contract attached to a campaign.
 *
 * `campaignId` came straight from the request body with nothing checking it,
 * and the contract's total was unrelated to the price the creator accepted —
 * the two halves of the audit's "four disconnected objects".
 */
describe('a contract tied to a campaign', () => {
  const tied = { ...draft, campaignId: 'camp-1' };

  it('refuses to attach one to a campaign the brand does not own', async () => {
    // Verified live before this test existed: an unrelated brand got a 201 and
    // the row stored the other brand's campaign id.
    const { service } = makeService(base, { campaign: { brandId: 'someone-else' } });
    await expect(service.create(BRAND, tied)).rejects.toThrow(NotFoundException);
  });

  it('refuses a campaign that does not exist', async () => {
    const { service } = makeService(base, { campaign: null });
    await expect(service.create(BRAND, tied)).rejects.toThrow(NotFoundException);
  });

  it('writes nothing when the campaign belongs to another brand', async () => {
    const { service, prisma } = makeService(base, { campaign: { brandId: 'someone-else' } });
    await expect(service.create(BRAND, tied)).rejects.toThrow();
    expect(prisma.contract.create).not.toHaveBeenCalled();
  });

  it('allows a campaign the brand owns', async () => {
    const { service, prisma } = makeService();
    await service.create(BRAND, tied);
    expect(prisma.contract.create).toHaveBeenCalled();
  });

  it('does not check a campaign when none is given', async () => {
    const { service, prisma } = makeService();
    await service.create(BRAND, draft);
    expect(prisma.campaign.findUnique).not.toHaveBeenCalled();
  });

  it('refuses a total that contradicts the agreed price', async () => {
    const { service } = makeService(base, { agreedAmount: 300_000n });
    await expect(service.create(BRAND, { ...tied, totalAmount: 500_000 })).rejects.toThrow(
      'has to say the same',
    );
  });

  it('allows a total that matches it', async () => {
    const { service, prisma } = makeService(base, { agreedAmount: 5_000_000n });
    await service.create(BRAND, tied);
    expect(prisma.contract.create).toHaveBeenCalled();
  });

  it('does not bind a deal where no offer was ever accepted', async () => {
    const { service, prisma } = makeService(base, { agreedAmount: null });
    await service.create(BRAND, { ...tied, totalAmount: 1234 });
    expect(prisma.contract.create).toHaveBeenCalled();
  });

  it('holds the same line when the total is edited afterwards', async () => {
    // Otherwise the check on create is one PUT away from meaning nothing.
    const { service } = makeService({ campaignId: 'camp-1' } as never, { agreedAmount: 300_000n });
    await expect(service.update('ct-1', BRAND, { totalAmount: 999_999 })).rejects.toThrow(
      'has to say the same',
    );
  });

  it('still allows an edit that keeps the agreed price', async () => {
    const { service, prisma } = makeService({ campaignId: 'camp-1' } as never, {
      agreedAmount: 300_000n,
    });
    await service.update('ct-1', BRAND, { totalAmount: 300_000 });
    expect(prisma.contract.update).toHaveBeenCalled();
  });
});

/**
 * What a contract records, and what it refuses.
 *
 * Acceptance already recorded who and when. These add *what* — a fingerprint
 * of the commercial terms taken when the contract was sent — and *until when*.
 */
describe('sending freezes the terms', () => {
  it('stores a hash of the commercial terms', async () => {
    const { service, prisma } = makeService({ status: ContractStatus.DRAFT });
    await service.send('ct-1', BRAND);
    expect(prisma.contract.update.mock.calls[0][0].data.termsHash).toMatch(/^[a-f0-9]{64}$/);
  });

  /*
   * Sending moved the contract to PENDING_SIGNATURE, froze the terms and
   * booked its expiry, and told nobody. The only notification this flow ever
   * produced was `contract.expired`, so a creator's first word about a
   * contract was that it had run out — and a deal both sides wanted stalled in
   * silence until then.
   */
  it('tells the creator a contract is waiting for them', async () => {
    const { service, notifier } = makeService({ status: ContractStatus.DRAFT });
    await service.send('ct-1', BRAND);

    expect(notifier.notify).toHaveBeenCalledTimes(1);
    const sent = notifier.notify.mock.calls[0][0];
    // The creator signs it; the brand is the one who just sent it.
    expect(sent.userId).toBe(CREATOR);
    expect(sent.key).toBe('contract.sent:ct-1');
    // The amount carries a currency, because the screen prints this as it is.
    expect(sent.body).toContain('₹');
  });

  it('tells nobody when the send is refused', async () => {
    // Only the drafting party may send. A notice about a contract that was
    // never sent is worse than none.
    const { service, notifier } = makeService({ status: ContractStatus.DRAFT });
    await expect(service.send('ct-1', CREATOR)).rejects.toThrow();

    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('stores a deadline when one is given', async () => {
    const when = new Date('2027-01-01');
    const { service, prisma } = makeService({ status: ContractStatus.DRAFT });
    await service.send('ct-1', BRAND, when);
    expect(prisma.contract.update.mock.calls[0][0].data.expiresAt).toEqual(when);
  });

  it('leaves it open when none is given — not every deal is time-limited', async () => {
    const { service, prisma } = makeService({ status: ContractStatus.DRAFT });
    await service.send('ct-1', BRAND);
    expect(prisma.contract.update.mock.calls[0][0].data.expiresAt).toBeUndefined();
  });

  it('the hash covers the amount, so a changed price would be detectable', async () => {
    const a = makeService({ status: ContractStatus.DRAFT, totalAmount: 100n });
    const b = makeService({ status: ContractStatus.DRAFT, totalAmount: 200n });
    await a.service.send('ct-1', BRAND);
    await b.service.send('ct-1', BRAND);
    expect(a.prisma.contract.update.mock.calls[0][0].data.termsHash).not.toBe(
      b.prisma.contract.update.mock.calls[0][0].data.termsHash,
    );
  });
});

describe('acceptance refuses what it should', () => {
  const sent = { status: ContractStatus.PENDING_SIGNATURE };

  it('refuses an expired contract', async () => {
    const { service } = makeService({ ...sent, expiresAt: new Date('2020-01-01') });
    await expect(service.accept('ct-1', CREATOR)).rejects.toThrow('has expired');
  });

  it('accepts one still inside its deadline', async () => {
    const { service } = makeService({ ...sent, expiresAt: new Date('2099-01-01') });
    await expect(service.accept('ct-1', CREATOR)).resolves.toBeDefined();
  });

  it('accepts one with no deadline at all', async () => {
    const { service } = makeService(sent);
    await expect(service.accept('ct-1', CREATOR)).resolves.toBeDefined();
  });

  it('refuses terms that no longer match the hash taken when it was sent', async () => {
    // Editing is refused after DRAFT, so this should never fire — which is
    // why it is worth having. If it does, something changed the terms of a
    // contract someone is about to be bound by.
    const { service } = makeService({ ...sent, termsHash: 'a'.repeat(64) });
    await expect(service.accept('ct-1', CREATOR)).rejects.toThrow('have changed');
  });
});

describe('viewing is recorded from a real read', () => {
  it('marks it seen when the counterparty opens it', async () => {
    const { service, prisma } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await service.findById('ct-1', CREATOR);
    expect(prisma.contract.updateMany.mock.calls[0][0].data.viewedByCreatorAt).toBeInstanceOf(Date);
  });

  it('does not mark a draft as seen — it has not been sent', async () => {
    const { service, prisma } = makeService({ status: ContractStatus.DRAFT });
    await service.findById('ct-1', CREATOR);
    expect(prisma.contract.updateMany).not.toHaveBeenCalled();
  });

  it('records the first view only, so the timestamp means first contact', async () => {
    const { service, prisma } = makeService({
      status: ContractStatus.PENDING_SIGNATURE,
      viewedByCreatorAt: new Date('2026-01-01'),
    });
    await service.findById('ct-1', CREATOR);
    expect(prisma.contract.updateMany).not.toHaveBeenCalled();
  });
});

/**
 * A sent contract, and who may unpick it.
 *
 * `PENDING_SIGNATURE → DRAFT` is a legitimate edge — a brand who spots a
 * mistake after sending should be able to fix it. What was wrong is who could
 * do it and what survived it.
 */
describe('pulling a sent contract back', () => {
  const sent = { status: ContractStatus.PENDING_SIGNATURE };

  it('lets the brand who sent it recall it', async () => {
    const { service } = makeService(sent);
    await expect(service.transition('ct-1', BRAND, ContractStatus.DRAFT)).resolves.toBeDefined();
  });

  it('does not let the creator recall the contract sent to them', async () => {
    const { service } = makeService(sent);
    await expect(service.transition('ct-1', CREATOR, ContractStatus.DRAFT)).rejects.toThrow(
      /only the brand who sent/i,
    );
  });

  it('voids the acceptances and views recorded against the version being recalled', async () => {
    // Otherwise the brand edits the terms and the row still says the creator
    // read and accepted them.
    const { service, tx } = makeService(sent);
    await service.transition('ct-1', BRAND, ContractStatus.DRAFT);
    expect(tx.contract.update.mock.calls[0][0].data).toMatchObject({
      brandSignature: null,
      creatorSignature: null,
      viewedByBrandAt: null,
      viewedByCreatorAt: null,
      termsHash: null,
    });
  });
});

describe('terminating a contract', () => {
  it('refuses while money is still held against the deal', async () => {
    // Terminating does not touch escrow, which is right — but it leaves a
    // TERMINATED contract standing beside money held for the same deal.
    const { service } = makeService(
      { status: ContractStatus.SIGNED },
      { liveEscrow: { id: 'esc-1' } },
    );
    await expect(service.transition('ct-1', BRAND, ContractStatus.TERMINATED)).rejects.toThrow(
      /held in escrow/i,
    );
  });

  it('allows it once nothing is held', async () => {
    const { service } = makeService({ status: ContractStatus.SIGNED });
    await expect(service.transition('ct-1', BRAND, ContractStatus.TERMINATED)).resolves.toBeDefined();
  });

  it('leaves an unsent draft freely abandonable', async () => {
    const { service } = makeService(
      { status: ContractStatus.DRAFT },
      { liveEscrow: { id: 'esc-1' } },
    );
    await expect(service.transition('ct-1', BRAND, ContractStatus.TERMINATED)).resolves.toBeDefined();
  });

  it('allows terminating a contract that names no campaign', async () => {
    // Nothing to hold money against.
    const { service } = makeService(
      { status: ContractStatus.SIGNED, campaignId: null },
      { liveEscrow: { id: 'esc-1' } },
    );
    await expect(service.transition('ct-1', BRAND, ContractStatus.TERMINATED)).resolves.toBeDefined();
  });
});

/**
 * `contract.sent` announced itself; the acceptance did not. So a brand who sent
 * a contract had no way of learning it had been signed except by opening it —
 * and until both sides have signed, they cannot fund.
 */
describe('the other side hears about an acceptance', () => {
  it('tells the counterparty, not the person who just signed', async () => {
    const { service, notifier } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await service.accept('ct-1', BRAND);

    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: CREATOR, key: 'contract.accepted:ct-1:one' }),
    );
  });

  it('says the document binds once the second signature lands', async () => {
    const { service, notifier } = makeService({
      status: ContractStatus.PENDING_SIGNATURE,
      creatorSignedAt: new Date('2026-09-01'),
    });
    await service.accept('ct-1', BRAND);

    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'contract.accepted:ct-1:both',
        title: 'Your contract is signed',
      }),
    );
  });
});

/**
 * A contract that ends before it was ever signed is a different fact.
 *
 * Both end as TERMINATED — the document is over either way, and a second status
 * would be a migration to say what the dates already say. But "we ended our
 * agreement" and "there was never an agreement" read identically in a record
 * that calls both `contract.terminated`, and an arbitrator reading a dispute
 * pack is deciding partly on which one happened.
 */
describe('a contract nobody signed', () => {
  it('is recorded as declined, not as terminated', async () => {
    const { service, audit } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await service.transition('ct-1', CREATOR, ContractStatus.TERMINATED);

    expect(audit.recordIn).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'contract.declined' }),
    );
  });

  it('INVENTS NO NEW STATUS — it is still TERMINATED', async () => {
    // The distinction belongs in the event, not in a column somebody then has
    // to handle everywhere a status is read.
    const { service, tx } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await service.transition('ct-1', CREATOR, ContractStatus.TERMINATED);

    expect(tx.contract.update.mock.calls[0][0].data.status).toBe(ContractStatus.TERMINATED);
  });

  it('says who ended it and whether they had signed', async () => {
    // Refusing somebody else's document and taking back your own are not the
    // same act. The record says which; it does not judge either.
    const { service, audit } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await service.transition('ct-1', CREATOR, ContractStatus.TERMINATED);

    const entry = audit.recordIn.mock.calls[0][1];
    expect(entry.metadata).toMatchObject({ endedBy: 'creator', hadSigned: false });
  });

  it('tells the other side, who was waiting on a signature', async () => {
    const { service, notifier } = makeService({ status: ContractStatus.PENDING_SIGNATURE });
    await service.transition('ct-1', CREATOR, ContractStatus.TERMINATED);

    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: BRAND, key: 'contract.declined:ct-1' }),
    );
  });

  it('still calls it terminated when the contract was live', async () => {
    // Ending an agreement that existed is the other fact, and it keeps its name.
    const { service, audit } = makeService({ status: ContractStatus.ACTIVE });
    await service.transition('ct-1', BRAND, ContractStatus.TERMINATED);

    expect(audit.recordIn).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'contract.terminated' }),
    );
  });
});

describe('the template a contract is drafted from', () => {
  /*
   * `templateId` was taken from the body and stored unchecked, then handed to
   * `countUse`, which increments `usageCount` on that row. `list()` orders by
   * that number — so any brand could reorder another organisation's shelf of
   * templates without being able to read a single one of them.
   *
   * Nothing leaked, and `get` still refuses the body. That is the reason this
   * is a small finding and not a large one; it is not a reason to leave a write
   * to somebody else's row in place.
   */
  it('REFUSES ONE BELONGING TO ANOTHER ORGANISATION', async () => {
    const { service, prisma, templates } = makeService(base, { templateVisible: false });

    await expect(
      service.create(BRAND, { ...draft, templateId: 'tpl-theirs' }),
    ).rejects.toThrow(NotFoundException);

    expect(prisma.contract.create).not.toHaveBeenCalled();
    expect(templates.countUse).not.toHaveBeenCalled();
  });

  it('accepts one the brand may see, and counts the use', async () => {
    const { service, templates } = makeService();

    await service.create(BRAND, { ...draft, templateId: 'tpl-mine' });

    expect(templates.get).toHaveBeenCalledWith(BRAND, 'tpl-mine');
    expect(templates.countUse).toHaveBeenCalledWith('tpl-mine');
  });

  it('still drafts a contract with no template at all', async () => {
    const { service, templates } = makeService();

    await service.create(BRAND, draft);

    expect(templates.get).not.toHaveBeenCalled();
    expect(templates.countUse).not.toHaveBeenCalled();
  });
});
