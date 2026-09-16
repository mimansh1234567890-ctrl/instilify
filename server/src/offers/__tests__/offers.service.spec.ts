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
  expiresAt: null as Date | null,
  // Accepting claims a place on the campaign, so the offer carries it.
  application: {
    campaignId: 'camp-1',
    status: ApplicationStatus.PENDING,
    campaign: { maxCreators: 3 },
  },
};

function makeService(
  opts: {
    application?: unknown;
    offer?: unknown;
    /** Rows the lapse write claims. */
    lapsed?: number;
    /** Rows the campaign slot claim matches. 0 = the campaign is full. */
    slotClaimed?: number;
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
      /**
       * Honours `where.status`, because the place claim now turns on it.
       *
       * Acceptance decides whether to take a place from whether *this* write is
       * the one that moved the application to ACCEPTED — a count, not the
       * status read before the transaction. A double that always answered 1
       * would have reported a place claimed for an application already
       * accepted, which is the behaviour the test below exists to forbid.
       *
       * `{ status: { not: ACCEPTED } }` matches nothing when the row is already
       * ACCEPTED, exactly as Postgres would.
       */
      updateMany: jest.fn().mockImplementation(({ where }: { where?: Record<string, unknown> }) => {
        const wantsUnaccepted =
          typeof where?.status === 'object' &&
          (where.status as Record<string, unknown>)?.not === ApplicationStatus.ACCEPTED;
        const current = (
          (opts.offer as { application?: { status?: ApplicationStatus } } | undefined)?.application ??
          pendingOffer.application
        ).status;
        if (wantsUnaccepted && current === ApplicationStatus.ACCEPTED) {
          return Promise.resolve({ count: 0 });
        }
        return Promise.resolve({ count: 1 });
      }),
    },
    campaign: {
      // The conditional slot claim; 0 means the campaign is full.
      updateMany: jest.fn().mockResolvedValue({ count: opts.slotClaimed ?? 1 }),
    },
  };
  const prisma = {
    offerLapse: undefined,
    campaignApplication: {
      findUnique: jest
        .fn()
        .mockResolvedValue(opts.application === undefined ? application : opts.application),
    },
    offer: {
      findUnique: jest.fn().mockResolvedValue(opts.offer === undefined ? pendingOffer : opts.offer),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: opts.lapsed ?? 1 }),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };
  const audit = { record: jest.fn(), recordIn: jest.fn() };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined), counterpartyOf: jest.fn() };
  // Deadlines are scheduled at this boundary; the worker is Phase 1.
  const tasks = { schedule: jest.fn().mockResolvedValue(null) };
  return {
    service: new OffersService(prisma as never, audit as never, notifier as never, tasks as never),
    prisma,
    tx,
    audit,
    notifier,
  };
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

  it('accepts the applicant onto the campaign, conditionally', async () => {
    /**
     * ACCEPTED comes with the price: funding requires an accepted applicant, so
     * agreeing an amount and then being unable to pay it was two steps for one
     * decision, with the second invisible.
     *
     * It is set by a conditional write rather than alongside the amount,
     * because that write is also what decides who takes a campaign place. Two
     * offers can be PENDING on one application at once — nothing in the
     * database forbids it — and deciding from the status read before the
     * transaction let both acceptances claim a place for the same creator.
     */
    const { service, tx } = makeService();
    await service.accept('off-1', CREATOR);

    expect(tx.campaignApplication.updateMany).toHaveBeenCalledWith({
      where: { id: 'app-1', status: { not: ApplicationStatus.ACCEPTED } },
      data: { status: ApplicationStatus.ACCEPTED },
    });
  });

  it('takes one of the campaign places', async () => {
    const { service, tx } = makeService();
    await service.accept('off-1', CREATOR);
    expect(tx.campaign.updateMany.mock.calls[0][0].data).toEqual({
      acceptedCount: { increment: 1 },
    });
  });

  it('refuses when the campaign is already full', async () => {
    // Otherwise two creators each accepting an offer could both take the last
    // place.
    const { service } = makeService({ slotClaimed: 0 });
    await expect(service.accept('off-1', CREATOR)).rejects.toThrow('no places left');
  });

  it('does not take a second place for a creator already accepted', async () => {
    const { service, tx } = makeService({
      offer: {
        ...pendingOffer,
        application: { ...pendingOffer.application, status: ApplicationStatus.ACCEPTED },
      },
    });
    await service.accept('off-1', CREATOR);
    expect(tx.campaign.updateMany).not.toHaveBeenCalled();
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

/**
 * Offers lapse.
 *
 * A price quoted three weeks ago is not a price either side is still bound by.
 * There is no job runner in this application, so expiry is applied when the
 * offer is next used — a deadline that only takes effect when some background
 * process happens to run is a deadline that can be accepted past.
 */
/**
 * `offer.proposed` and `offer.accepted` both announced themselves. The two ways
 * an offer ends badly announced nothing — so whoever was waiting went on
 * waiting on an offer that had already been decided.
 */
describe('the two ways an offer ends badly', () => {
  it('tells the proposer their offer was turned down', async () => {
    const { service, notifier } = makeService();
    await service.reject('off-1', CREATOR);

    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: BRAND, key: 'offer.rejected:off-1' }),
    );
  });

  it('tells the other side when an offer is withdrawn', async () => {
    const { service, notifier } = makeService();
    notifier.counterpartyOf.mockResolvedValue(CREATOR);
    await service.withdraw('off-1', BRAND);

    expect(notifier.counterpartyOf).toHaveBeenCalledWith('camp-1', BRAND);
    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: CREATOR, key: 'offer.withdrawn:off-1' }),
    );
  });

  it('still withdraws when there is nobody on the other side yet', async () => {
    // An application nobody has been accepted on has no counterparty to tell.
    const { service, notifier } = makeService();
    notifier.counterpartyOf.mockResolvedValue(null);

    await expect(service.withdraw('off-1', BRAND)).resolves.toBeDefined();
    expect(notifier.notify).not.toHaveBeenCalled();
  });
});

describe('expiry', () => {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);

  it('refuses an offer that would expire in the past', async () => {
    const { service } = makeService();
    await expect(
      service.propose('app-1', BRAND, { amount: 500_000, expiresAt: yesterday.toISOString() }),
    ).rejects.toThrow('cannot expire in the past');
  });

  it('refuses an unparseable deadline rather than storing it as Invalid Date', async () => {
    const { service } = makeService();
    await expect(
      service.propose('app-1', BRAND, { amount: 500_000, expiresAt: 'not a date' }),
    ).rejects.toThrow('cannot expire in the past');
  });

  it('stores a future deadline', async () => {
    const { service, tx } = makeService();
    await service.propose('app-1', BRAND, { amount: 500_000, expiresAt: tomorrow.toISOString() });
    expect(tx.offer.create.mock.calls[0][0].data.expiresAt).toEqual(tomorrow);
  });

  it('cannot be accepted after its deadline', async () => {
    const { service } = makeService({ offer: { ...pendingOffer, expiresAt: yesterday } });
    await expect(service.accept('off-1', CREATOR)).rejects.toThrow('has expired');
  });

  it('agrees no price when it has lapsed', async () => {
    const { service, tx } = makeService({ offer: { ...pendingOffer, expiresAt: yesterday } });
    await expect(service.accept('off-1', CREATOR)).rejects.toThrow();
    expect(tx.campaignApplication.update).not.toHaveBeenCalled();
  });

  it('retires the lapsed row so it does not stay PENDING for ever', async () => {
    const { service, prisma } = makeService({ offer: { ...pendingOffer, expiresAt: yesterday } });
    await expect(service.accept('off-1', CREATOR)).rejects.toThrow();
    expect(prisma.offer.updateMany).toHaveBeenCalledWith({
      // Conditional, so it cannot overwrite a decision that landed in the same
      // instant.
      where: { id: 'off-1', status: OfferStatus.PENDING },
      data: { status: OfferStatus.EXPIRED, respondedAt: expect.any(Date) },
    });
  });

  it('leaves an offer inside its deadline alone', async () => {
    const { service, prisma } = makeService({ offer: { ...pendingOffer, expiresAt: tomorrow } });
    await service.accept('off-1', CREATOR);
    expect(prisma.offer.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: OfferStatus.EXPIRED }) }),
    );
  });

  it('leaves an offer with no deadline alone', async () => {
    const { service } = makeService();
    await expect(service.accept('off-1', CREATOR)).resolves.toBeDefined();
  });
});

describe('a superseded offer is never rewritten', () => {
  it('marks the application NEGOTIATING when an offer is made', async () => {
    // NEGOTIATING is not settable by hand — it means an offer exists, so it is
    // written where one just did.
    const { service, tx } = makeService();
    await service.propose('app-1', BRAND, { amount: 500_000 });
    const call = tx.campaignApplication.updateMany.mock.calls[0][0];
    expect(call.data).toEqual({ status: ApplicationStatus.NEGOTIATING });
    // Conditional on the statuses that precede it, so a live negotiation
    // cannot drag an accepted application backwards.
    expect(call.where.status.in).not.toContain(ApplicationStatus.ACCEPTED);
  });

  it('changes only the status of the offer it supersedes, never its terms', async () => {
    const { service, tx } = makeService();
    await service.propose('app-1', CREATOR, { amount: 600_000 });
    const supersede = tx.offer.updateMany.mock.calls[0][0];
    expect(Object.keys(supersede.data).sort()).toEqual(['respondedAt', 'status']);
  });

  it('changes only the status when an offer is rejected', async () => {
    const { service, tx } = makeService();
    await service.reject('off-1', CREATOR);
    expect(Object.keys(tx.offer.update.mock.calls[0][0].data).sort()).toEqual([
      'respondedAt',
      'status',
    ]);
  });
});
