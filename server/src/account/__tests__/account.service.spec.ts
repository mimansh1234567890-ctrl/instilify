import { BadRequestException } from '@nestjs/common';
import { DisputeStatus, EscrowStatus } from '@prisma/client';

import { AccountService } from '../account.service';

/**
 * Account deletion, export and consent.
 *
 * The deletion guards are the point: an account cannot be used to walk away
 * from a balance, funded escrow, or an open dispute that is holding someone
 * else's money. And the tombstone must strip PII while leaving the row, since
 * the ledger and the other party's records reference it.
 */

const USER = 'user-1';

function makeService(over: {
  available?: bigint;
  brandEscrows?: number;
  creatorEscrows?: number;
  openDisputes?: number;
} = {}) {
  const prisma = {
    user: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    escrow: {
      count: jest.fn().mockImplementation(({ where }) =>
        Promise.resolve(where.brandId ? (over.brandEscrows ?? 0) : (over.creatorEscrows ?? 0)),
      ),
      findMany: jest.fn().mockResolvedValue([]),
    },
    dispute: { count: jest.fn().mockResolvedValue(over.openDisputes ?? 0), findMany: jest.fn().mockResolvedValue([]) },
    refreshToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    creatorProfile: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    consentRecord: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'c-1', ...data })),
      findMany: jest.fn().mockResolvedValue([]),
    },
    campaign: { findMany: jest.fn().mockResolvedValue([]) },
    campaignApplication: { findMany: jest.fn().mockResolvedValue([]) },
    contract: { findMany: jest.fn().mockResolvedValue([]) },
    invoice: { findMany: jest.fn().mockResolvedValue([]) },
    transaction: { findMany: jest.fn().mockResolvedValue([]) },
    review: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  const ledger = { availableBalance: jest.fn().mockResolvedValue(over.available ?? 0n) };
  return { service: new AccountService(prisma as never, ledger as never), prisma, ledger };
}

describe('deleteAccount guards', () => {
  it('refuses while the user still has a balance', async () => {
    const { service } = makeService({ available: 5000n });
    await expect(service.deleteAccount(USER)).rejects.toThrow('Withdraw your balance');
  });

  it('refuses while a brand still holds funded escrow', async () => {
    const { service } = makeService({ brandEscrows: 1 });
    await expect(service.deleteAccount(USER)).rejects.toThrow('escrow that is still funded');
  });

  it('refuses while a creator is owed funded escrow', async () => {
    const { service } = makeService({ creatorEscrows: 1 });
    await expect(service.deleteAccount(USER)).rejects.toThrow('escrow that is still funded');
  });

  it('refuses while a dispute is open', async () => {
    const { service } = makeService({ openDisputes: 1 });
    await expect(service.deleteAccount(USER)).rejects.toThrow('open dispute');
  });

  it('deletes cleanly when nothing is unsettled', async () => {
    const { service, prisma } = makeService();
    await expect(service.deleteAccount(USER)).resolves.toEqual({ deleted: true });
    expect(prisma.$transaction).toHaveBeenCalled();
  });
});

describe('deleteAccount tombstone', () => {
  it('strips PII and frees the unique columns without deleting the row', async () => {
    const { service, prisma } = makeService();
    await service.deleteAccount(USER);

    // The user.update is the first op in the transaction array.
    const update = prisma.user.update.mock.calls[0][0].data;
    expect(update.deletedAt).toBeInstanceOf(Date);
    expect(update.email).toMatch(/^deleted\+.*@instilify\.invalid$/);
    expect(update.handle).toMatch(/^deleted_/);
    expect(update.name).toBe('Deleted user');
    expect(update.passwordHash).toBeNull();
    expect(update.pushToken).toBeNull();
  });

  it('revokes every session', async () => {
    const { service, prisma } = makeService();
    await service.deleteAccount(USER);
    expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({ userId: USER, revokedAt: null });
  });
});

describe('exportData', () => {
  it('never includes the password hash', async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue({ id: USER, name: 'A', passwordHash: 'secret', creatorProfile: null });
    const out = await service.exportData(USER);
    expect(JSON.stringify(out)).not.toContain('secret');
    expect(out.profile).not.toHaveProperty('passwordHash');
  });
});

describe('consent', () => {
  it('records a versioned acceptance', async () => {
    const { service, prisma } = makeService();
    await service.recordConsent(USER, 'terms', '1.2.3.4');
    const row = prisma.consentRecord.create.mock.calls[0][0].data;
    expect(row).toMatchObject({ userId: USER, type: 'terms', accepted: true, ipAddress: '1.2.3.4' });
    expect(row.version).toBeTruthy();
  });

  it('reports a document as out of date when the accepted version differs', async () => {
    const { service, prisma } = makeService();
    prisma.consentRecord.findMany.mockResolvedValue([
      { type: 'terms', version: 'ancient', accepted: true, createdAt: new Date() },
    ]);
    const status = await service.consentStatus(USER);
    const terms = status.find((s) => s.type === 'terms')!;
    expect(terms.upToDate).toBe(false);
    const privacy = status.find((s) => s.type === 'privacy')!;
    expect(privacy.acceptedVersion).toBeNull();
  });
});
