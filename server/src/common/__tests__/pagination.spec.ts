import { clampTake, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '../pagination';
import { ContractsService } from '../../contracts/contracts.service';
import { DisputesService } from '../../disputes/disputes.service';
import { InvoicesService } from '../../invoices/invoices.service';
import { UserRole } from '@prisma/client';

/**
 * The cap on how much a list endpoint can return.
 *
 * Several `findMany` calls had no `take`, so the response grew without bound as
 * an account accumulated rows. These pin both the helper and the fact that the
 * critical list services actually pass a bounded take to Prisma — a regression
 * that dropped the cap would return here, not in production.
 */

describe('clampTake', () => {
  it('defaults when nothing is asked for', () => {
    expect(clampTake(undefined)).toBe(DEFAULT_PAGE_SIZE);
  });

  it('ceilings an oversized request at the maximum', () => {
    expect(clampTake(10_000)).toBe(MAX_PAGE_SIZE);
    expect(clampTake(MAX_PAGE_SIZE + 1)).toBe(MAX_PAGE_SIZE);
  });

  it('rejects junk and non-positive values back to the default', () => {
    expect(clampTake(0)).toBe(DEFAULT_PAGE_SIZE);
    expect(clampTake(-5)).toBe(DEFAULT_PAGE_SIZE);
    expect(clampTake(NaN)).toBe(DEFAULT_PAGE_SIZE);
    expect(clampTake(Infinity)).toBe(DEFAULT_PAGE_SIZE);
  });

  it('passes a sensible request through, floored to an integer', () => {
    expect(clampTake(20)).toBe(20);
    expect(clampTake(20.9)).toBe(20);
  });
});

describe('critical list services always bound their query', () => {
  const takeOf = (findMany: jest.Mock) => findMany.mock.calls[0][0].take;

  it('contracts.findAll passes a bounded take', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const svc = new ContractsService(
      { contract: { findMany } } as never, {} as never, {} as never, {} as never,
      { countUse: jest.fn() } as never,
    );
    await svc.findAll('user-1');
    expect(takeOf(findMany)).toBe(DEFAULT_PAGE_SIZE);

    await svc.findAll('user-1', undefined, undefined, 10_000);
    expect(findMany.mock.calls[1][0].take).toBe(MAX_PAGE_SIZE);
  });

  it('disputes.findAll passes a bounded take', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const svc = new DisputesService(
      { dispute: { findMany } } as never, {} as never, {} as never, {} as never, {} as never,
    );
    await svc.findAll({ id: 'u', role: UserRole.CREATOR });
    expect(takeOf(findMany)).toBe(DEFAULT_PAGE_SIZE);
  });

  it('invoices.findAll passes a bounded take', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const svc = new InvoicesService({ invoice: { findMany } } as never);
    await svc.findAll('user-1');
    expect(takeOf(findMany)).toBe(DEFAULT_PAGE_SIZE);
  });
});
