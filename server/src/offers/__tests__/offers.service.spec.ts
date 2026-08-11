import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApplicationStatus, OfferStatus } from '@prisma/client';

import { OffersService } from '../offers.service';

/**
 * Negotiation rules.
 *
 * The two that matter are that there is only ever one live offer, and that
 * nobody can accept their own. Everything else is a consequence of those.
 */

const BRAND = 'brand-1';
const CREATOR = 'creator-1';
const OUTSIDER = 'nobody';

const application = {
  id: 'app-1',
  creatorId: CREATOR,
  status: ApplicationStatus.PENDING,
  agreedAmount: null as bigint | null,
  campaign: { brandId: BRAND },
};

const pendingOffer = {
  id: 'off-1',
  applicationId: 'app-1',
  proposedById: BRAND,
  amount: 500_000n,
  status: OfferStatus.PENDING,
};

function makeService(
  opts: {
    application?: unknown;
    offer?: unknown;
    /** Rows the conditional accept claim matches. 0 = superseded meanwhile. */
    claimed?: number;
  } = {},
) {
  const tx = {
    offer: {
      updateMany: jest.fn().mockResolvedValue({ count: opts.claimed ?? 1 }),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'off-new', ...data })),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'off-1', ...data })),
    },
    campaignApplication: {
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'app-1', ...data })),
    },
  };
  const prisma = {
    campaignApplication: {
      findUnique: jest
        .fn()
        .mockResolvedValue(opts.application === undefined ? application : opts.application),
    },
    offer: {
      findUnique: jest.fn().mockResolvedValue(opts.offer === undefined ? pendingOffer : opts.offer),
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };
  const audit = { record: jest.fn(), recordIn: jest.fn() };
  return { service: new OffersService(prisma as never, audit as never), prisma, tx, audit };
}

describe('who may see a negotiation', () => {
  it.each([
    ['the brand', BRAND],
    ['the creator', CREATOR],
  ])('lets %s read it', async (_who, userId) => {
    const { service } = makeService();
    await expect(service.findForApplication('app-1', userId)).resolves.toEqual([]);
  });

  it('tells an outsider the application does not exist, rather than that they may not look', async () => {
    const { service } = makeService();
    await expect(service.findForApplication('app-1', OUTSIDER)).rejects.toThrow(NotFoundException);
  });

  it('404s a missing application', async () => {
    const { service } = makeService({ application: null });
    await expect(service.findForApplication('app-1', BRAND)).rejects.toThrow(NotFoundException);
  });
});

describe('proposing', () => {
  it('rejects sub-paise amounts instead of rounding them', async () => {
    const { service } = makeService();
    await expect(service.propose('app-1', BRAND, { amount: 500.5 })).rejects.toThrow(
      'whole number of paise',
    );
  });

  it.each([0, -1])('rejects an amount of %s', async (amount) => {
    const { service } = makeService();
    await expect(service.propose('app-1', BRAND, { amount })).rejects.toThrow(BadRequestException);
  });

  it('supersedes the live offer in the same transaction as the new one', async () => {
    const { service, tx } = makeService();
    await service.propose('app-1', CREATOR, { amount: 600_000 });

    // The counter must close what came before, conditional on it still being
    // open — otherwise two live offers exist and both are acceptable.
    expect(tx.offer.updateMany).toHaveBeenCalledWith({
      where: { applicationId: 'app-1', status: OfferStatus.PENDING },
      data: { status: OfferStatus.COUNTERED, respondedAt: expect.any(Date) },
    });
    expect(tx.offer.create).toHaveBeenCalled();
  });

  it('stores the amount as paise, not as a float', async () => {
    const { service, tx } = makeService();
    await service.propose('app-1', CREATOR, { amount: 600_000 });
    expect(tx.offer.create.mock.calls[0][0].data.amount).toBe(600_000n);
  });

  it('refuses once a price has already been agreed', async () => {
    const { service } = makeService({ application: { ...application, agreedAmount: 500_000n } });
    await expect(service.propose('app-1', BRAND, { amount: 400_000 })).rejects.toThrow(
      'already has an agreed price',
    );
  });

  it.each([ApplicationStatus.REJECTED, ApplicationStatus.WITHDRAWN])(
    'refuses on a %s application',
    async (status) => {
      const { service } = makeService({ application: { ...application, status } });
      await expect(service.propose('app-1', BRAND, { amount: 400_000 })).rejects.toThrow('closed');
    },
  );

  it('does not let an outsider open one', async () => {
    const { service } = makeService();
    await expect(service.propose('app-1', OUTSIDER, { amount: 400_000 })).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('accepting', () => {
  it('refuses to let the author accept their own offer', async () => {
    const { service } = makeService();
    await expect(service.accept('off-1', BRAND)).rejects.toThrow('cannot accept your own offer');
  });

  it('writes the accepted amount onto the application, which is what escrow funds from', async () => {
    const { service, tx } = makeService();
    await service.accept('off-1', CREATOR);
    expect(tx.campaignApplication.update).toHaveBeenCalledWith({
      where: { id: 'app-1' },
      data: { agreedAmount: 500_000n },
    });
  });

  it('claims the offer conditionally, so a counter that landed first wins', async () => {
    const { service, tx } = makeService();
    await service.accept('off-1', CREATOR);
    expect(tx.offer.updateMany.mock.calls[0][0].where).toEqual({
      id: 'off-1',
      status: OfferStatus.PENDING,
    });
  });

  it('stops without agreeing a price when the claim is lost', async () => {
    const { service, tx } = makeService({ claimed: 0 });
    await expect(service.accept('off-1', CREATOR)).rejects.toThrow('no longer open');
    expect(tx.campaignApplication.update).not.toHaveBeenCalled();
  });

  it.each([OfferStatus.COUNTERED, OfferStatus.REJECTED, OfferStatus.WITHDRAWN, OfferStatus.ACCEPTED])(
    'refuses a %s offer',
    async (status) => {
      const { service } = makeService({ offer: { ...pendingOffer, status } });
      await expect(service.accept('off-1', CREATOR)).rejects.toThrow('Only the current offer');
    },
  );

  it('404s an offer belonging to someone else&apos;s application', async () => {
    const { service } = makeService();
    await expect(service.accept('off-1', OUTSIDER)).rejects.toThrow(NotFoundException);
  });
});

describe('rejecting and withdrawing', () => {
  it('lets the other party reject', async () => {
    const { service, tx } = makeService();
    await service.reject('off-1', CREATOR);
    expect(tx.offer.update.mock.calls[0][0].data.status).toBe(OfferStatus.REJECTED);
  });

  it('sends the author to withdraw rather than reject', async () => {
    const { service } = makeService();
    await expect(service.reject('off-1', BRAND)).rejects.toThrow('Withdraw your own offer');
  });

  it('lets the author withdraw', async () => {
    const { service, tx } = makeService();
    await service.withdraw('off-1', BRAND);
    expect(tx.offer.update.mock.calls[0][0].data.status).toBe(OfferStatus.WITHDRAWN);
  });

  it('does not let the other party withdraw an offer they did not make', async () => {
    const { service } = makeService();
    await expect(service.withdraw('off-1', CREATOR)).rejects.toThrow(ForbiddenException);
  });
});
