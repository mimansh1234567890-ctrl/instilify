import { LedgerAccountType } from '@prisma/client';

import { LedgerService } from '../ledger.service';

/**
 * An account belongs to a user or to the platform, never to neither.
 *
 * `accountFor` read `ref.userId ?? null`, so a caller with a mistyped or unset
 * variable created a USER_AVAILABLE row owned by nobody. Nothing would ever
 * find it again — every balance lookup is keyed on the user — so money posted
 * there would sit in an account that answers to no one while the ledger still
 * reconciled to zero globally.
 *
 * The development database holds exactly one, created after the migration that
 * swept the previous ones away. It carries no entries, which is the only
 * reason this is a near miss.
 */
function makeService() {
  const created: unknown[] = [];
  const prisma = {
    ledgerAccount: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn((args: any) => { created.push(args.data); return Promise.resolve({ id: 'acc-1' }); }),
    },
  };
  /* LedgerService counts its outcomes; the metrics sink is irrelevant here. */
  const metrics = { increment: jest.fn(), observe: jest.fn(), counter: jest.fn() };
  return { service: new LedgerService(prisma as never, metrics as never), prisma, created };
}

describe('who a ledger account belongs to', () => {
  it('refuses a user account with no user', async () => {
    const { service, prisma } = makeService();

    await expect(service.accountFor({ type: LedgerAccountType.USER_AVAILABLE } as never))
      .rejects.toThrow(/needs a userId/);
    expect(prisma.ledgerAccount.create).not.toHaveBeenCalled();
  });

  it('refuses a pending account with no user', async () => {
    const { service, prisma } = makeService();

    await expect(service.accountFor({ type: LedgerAccountType.USER_PENDING, userId: '' } as never))
      .rejects.toThrow(/needs a userId/);
    expect(prisma.ledgerAccount.create).not.toHaveBeenCalled();
  });

  it('refuses a platform account that carries one', async () => {
    const { service, prisma } = makeService();

    await expect(service.accountFor({ type: LedgerAccountType.PLATFORM_FEE, userId: 'u1' } as never))
      .rejects.toThrow(/must not carry a userId/);
    expect(prisma.ledgerAccount.create).not.toHaveBeenCalled();
  });

  it('still creates the two shapes that are legitimate', async () => {
    const a = makeService();
    await a.service.accountFor({ type: LedgerAccountType.USER_AVAILABLE, userId: 'u1' } as never);
    expect(a.created[0]).toMatchObject({ type: LedgerAccountType.USER_AVAILABLE, userId: 'u1' });

    const b = makeService();
    await b.service.accountFor({ type: LedgerAccountType.ESCROW_HELD } as never);
    expect(b.created[0]).toMatchObject({ type: LedgerAccountType.ESCROW_HELD, userId: null });
  });
});
