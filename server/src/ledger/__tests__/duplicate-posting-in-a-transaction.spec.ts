import { ConflictException } from '@nestjs/common';
import { LedgerAccountType, LedgerDirection } from '@prisma/client';

import { LedgerService } from '../ledger.service';
import { MetricsService } from '../../observability/metrics.service';

/**
 * The graceful-duplicate recovery never ran inside a transaction.
 *
 * `post` catches P2002 and reads the winning row back, so a racing second
 * caller gets the same answer the first got. The comment on it says why: the
 * loser used to throw P2002 out of a webhook handler as a 500, and the provider
 * read that as "not delivered" and retried.
 *
 * It only ever worked outside a transaction. Postgres aborts the whole
 * transaction on a constraint violation, so the read issued after one inside
 * `tx` fails with 25P02, "current transaction is aborted, commands ignored
 * until end of transaction block" — and what reached the caller was a
 * `PrismaClientUnknownRequestError` naming a line in `ledger.service.ts`. A
 * 500, which is what the recovery was written to prevent. Eleven of the
 * fourteen `ledger.post` call sites pass a transaction.
 *
 * Observed, not theorised: two staff resolving one dispute at the same moment
 * produced exactly that error, and it is what `dispute-resolution.e2e-spec.ts`
 * measured before the fix.
 *
 * Inside a transaction there is nothing to recover — rolling back is right,
 * because a duplicate must not half-commit. The fix is the shape of the
 * failure.
 */

const LEGS = [
  { accountId: 'acc-debit', direction: LedgerDirection.DEBIT, amount: 100n },
  { accountId: 'acc-credit', direction: LedgerDirection.CREDIT, amount: 100n },
];

const duplicate = Object.assign(new Error('unique'), { code: 'P2002' });

function makeService(opts: { onCreate?: () => Promise<unknown>; existing?: unknown } = {}) {
  const findUnique = jest.fn().mockResolvedValue(opts.existing ?? null);
  const create = jest.fn(opts.onCreate ?? (() => Promise.resolve({ id: 'post-1', entries: [] })));
  const prisma = {
    ledgerPosting: { findUnique, create },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) },
    ledgerAccount: { findFirst: jest.fn(), create: jest.fn() },
  };
  return { service: new LedgerService(prisma as never, new MetricsService()), prisma, findUnique };
}

const params = {
  idempotencyKey: 'dispute-award:dsp-1',
  refType: 'escrow',
  refId: 'esc-1',
  legs: LEGS,
};

describe('a duplicate posting inside a transaction', () => {
  it('is a conflict, not a query against a transaction that is already dead', async () => {
    const { service, prisma } = makeService({ onCreate: () => Promise.reject(duplicate) });

    // A different client object is what "inside a transaction" looks like here.
    const tx = {
      ledgerPosting: {
        findUnique: jest
          .fn()
          // The pre-check, before anything has gone wrong.
          .mockResolvedValueOnce(null)
          // And what Postgres answers to anything issued after the violation.
          .mockRejectedValue(
            Object.assign(new Error('current transaction is aborted'), { code: '25P02' }),
          ),
        create: jest.fn().mockRejectedValue(duplicate),
      },
      ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) },
    };

    await expect(service.post(params, tx as never)).rejects.toBeInstanceOf(ConflictException);

    // The read that could only have failed is never attempted.
    expect(tx.ledgerPosting.findUnique).toHaveBeenCalledTimes(1); // the pre-check only
    expect(prisma.ledgerPosting.create).not.toHaveBeenCalled();
  });

  it('still reads the winner back when there is no transaction', async () => {
    // The webhook path, which is what the recovery was written for.
    const winner = { id: 'post-winner', entries: [] };
    const { service, findUnique } = makeService({ onCreate: () => Promise.reject(duplicate) });
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(winner);

    await expect(service.post(params)).resolves.toBe(winner);
  });

  it('returns the existing posting without touching the constraint at all', async () => {
    // The ordinary repeat: the pre-check finds it and nothing is inserted.
    const existing = { id: 'post-existing', entries: [] };
    const { service, prisma } = makeService({ existing });

    await expect(service.post(params)).resolves.toBe(existing);
    expect(prisma.ledgerPosting.create).not.toHaveBeenCalled();
  });

  it('lets anything that is not a duplicate through unchanged', async () => {
    const other = Object.assign(new Error('deadlock'), { code: 'P2034' });
    const { service } = makeService({ onCreate: () => Promise.reject(other) });

    await expect(service.post(params)).rejects.toThrow('deadlock');
  });
});
