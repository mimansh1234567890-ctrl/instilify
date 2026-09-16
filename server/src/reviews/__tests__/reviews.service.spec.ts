import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CampaignStatus, EscrowStatus, Prisma } from '@prisma/client';

import { ReviewsService } from '../reviews.service';

/**
 * Reputation is only worth anything if it cannot be manufactured, so almost
 * every test here is about what makes a review *impossible*.
 */

const BRAND = 'brand-1';
const CREATOR = 'creator-1';
const OUTSIDER = 'nobody';

function makeService(
  opts: {
    campaign?: { status: CampaignStatus } | null;
    /** A RELEASED escrow between the two parties, i.e. proof money moved. */
    settled?: { brandId: string; creatorId: string } | null;
    existingReview?: unknown;
    review?: unknown;
    /** Makes `create` fail on the unique key, as a real duplicate would. */
    duplicate?: boolean;
  } = {},
) {
  const prisma = {
    campaign: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          opts.campaign === undefined ? { status: CampaignStatus.COMPLETED } : opts.campaign,
        ),
    },
    escrow: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          opts.settled === undefined ? { brandId: BRAND, creatorId: CREATOR } : opts.settled,
        ),
    },
    review: {
      findFirst: jest.fn().mockResolvedValue(opts.existingReview ?? null),
      findUnique: jest.fn().mockResolvedValue(opts.review ?? null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(({ data }) => {
        if (opts.duplicate) {
          return Promise.reject(
            new Prisma.PrismaClientKnownRequestError('dup', {
              code: 'P2002',
              clientVersion: '6',
            }),
          );
        }
        return Promise.resolve({ id: 'rev-1', ...data });
      }),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'rev-1', ...data })),
    },
  };
  const audit = { record: jest.fn(), recordIn: jest.fn() };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined) };
  const reputation = { refresh: jest.fn().mockResolvedValue(undefined) };
  const gamification = { checkAndAward: jest.fn().mockResolvedValue([]) };
  return {
    service: new ReviewsService(
      prisma as never, audit as never, notifier as never, reputation as never,
      gamification as never,
    ),
    prisma, audit, notifier, reputation, gamification,
  };
}

const good = { rating: 5, comment: 'Delivered early and on brief.' };

describe('a review requires a deal that actually happened', () => {
  it('refuses while the campaign is still running', async () => {
    const { service } = makeService({ campaign: { status: CampaignStatus.ACTIVE } });
    await expect(service.create('camp-1', BRAND, good)).rejects.toThrow('not complete yet');
  });

  it('refuses when no escrow between the two was ever released', async () => {
    // A brand that never funded anything has nothing to say about a creator.
    const { service } = makeService({ settled: null });
    await expect(service.create('camp-1', BRAND, good)).rejects.toThrow(
      'Only the two sides of a paid deal',
    );
  });

  it('refuses a stranger to the campaign', async () => {
    const { service } = makeService({ settled: null });
    await expect(service.create('camp-1', OUTSIDER, good)).rejects.toThrow(BadRequestException);
  });

  it('404s a campaign that does not exist', async () => {
    const { service } = makeService({ campaign: null });
    await expect(service.create('camp-1', BRAND, good)).rejects.toThrow(NotFoundException);
  });

  it('writes nothing when the gate refuses', async () => {
    const { service, prisma } = makeService({ settled: null });
    await expect(service.create('camp-1', BRAND, good)).rejects.toThrow();
    expect(prisma.review.create).not.toHaveBeenCalled();
  });
});

describe('who is being reviewed is derived, never named', () => {
  it('reviews the creator when the brand writes it', async () => {
    const { service, prisma } = makeService();
    await service.create('camp-1', BRAND, good);
    expect(prisma.review.create.mock.calls[0][0].data).toMatchObject({
      reviewerId: BRAND,
      revieweeId: CREATOR,
    });
  });

  /*
   * Reputation here is what a brand reads before hiring, and it was changing
   * without the person it belongs to hearing anything. The whole module
   * recorded to the audit log and sent nothing, so a creator found out they had
   * been rated by opening their own profile.
   */
  it('tells the person who was reviewed, not the one who wrote it', async () => {
    const { service, notifier } = makeService();
    await service.create('camp-1', BRAND, good);

    expect(notifier.notify).toHaveBeenCalledTimes(1);
    const sent = notifier.notify.mock.calls[0][0];
    expect(sent.userId).toBe(CREATOR);
    // The rating is in the message. A notification you have to open to learn
    // whether it is good news is worse for a bad review, not kinder.
    expect(sent.body).toContain(String(good.rating));
  });

  it('tells nobody when the review is refused', async () => {
    // A second review on the same deal is rejected by the unique key, and a
    // notification for a review that was never written would be a lie.
    const { service, prisma, notifier } = makeService();
    prisma.review.create.mockRejectedValueOnce(
      Object.assign(new Error('dup'), { code: 'P2002', name: 'PrismaClientKnownRequestError' }),
    );
    await expect(service.create('camp-1', BRAND, good)).rejects.toThrow();

    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('reviews the brand when the creator writes it', async () => {
    const { service, prisma } = makeService();
    await service.create('camp-1', CREATOR, good);
    expect(prisma.review.create.mock.calls[0][0].data).toMatchObject({
      reviewerId: CREATOR,
      revieweeId: BRAND,
    });
  });

  it('cannot be pointed at someone who was not on the deal', async () => {
    // There is no revieweeId parameter at all — this is a structural
    // guarantee rather than a validation rule.
    const { service } = makeService();
    const result = await service.create('camp-1', BRAND, good);
    expect(result).toMatchObject({ revieweeId: CREATOR });
  });

  it('refuses a self-review even if the deal claims both sides are you', async () => {
    const { service } = makeService({ settled: { brandId: BRAND, creatorId: BRAND } });
    await expect(service.create('camp-1', BRAND, good)).rejects.toThrow('cannot review yourself');
  });
});

describe('one review each', () => {
  it('turns the unique-key violation into an answer, not a 500', async () => {
    const { service } = makeService({ duplicate: true });
    await expect(service.create('camp-1', BRAND, good)).rejects.toThrow('already reviewed');
  });

  it('reports ineligibility before the attempt', async () => {
    const { service } = makeService({ existingReview: { id: 'rev-1' } });
    await expect(service.eligibility('camp-1', BRAND)).resolves.toMatchObject({
      canReview: false,
      reason: 'You have already reviewed this deal',
    });
  });

  it('reports eligibility when the deal qualifies', async () => {
    const { service } = makeService();
    await expect(service.eligibility('camp-1', BRAND)).resolves.toEqual({
      canReview: true,
      revieweeId: CREATOR,
    });
  });

  it('reports ineligibility rather than throwing for an unfinished campaign', async () => {
    const { service } = makeService({ campaign: { status: CampaignStatus.ACTIVE } });
    await expect(service.eligibility('camp-1', BRAND)).resolves.toMatchObject({ canReview: false });
  });
});

describe('scores', () => {
  it.each([0, 6, 2.5, Number.NaN])('refuses a rating of %s', async (rating) => {
    const { service } = makeService();
    await expect(service.create('camp-1', BRAND, { rating })).rejects.toThrow('1 to 5');
  });

  it('refuses an out-of-range factor', async () => {
    const { service } = makeService();
    await expect(service.create('camp-1', BRAND, { rating: 5, quality: 9 })).rejects.toThrow(
      'quality must be',
    );
  });

  it('accepts the factors when they are in range', async () => {
    const { service, prisma } = makeService();
    await service.create('camp-1', BRAND, { rating: 4, quality: 5, timeliness: 3 });
    expect(prisma.review.create.mock.calls[0][0].data).toMatchObject({ quality: 5, timeliness: 3 });
  });

  it('leaves omitted factors null rather than inventing a score', async () => {
    const { service, prisma } = makeService();
    await service.create('camp-1', BRAND, { rating: 4 });
    expect(prisma.review.create.mock.calls[0][0].data.quality).toBeNull();
  });
});

describe('the reviewed party replies once', () => {
  const review = { id: 'rev-1', revieweeId: CREATOR, response: '' };

  it('lets the subject reply', async () => {
    const { service, prisma } = makeService({ review });
    await service.respond('rev-1', CREATOR, 'Thanks — good brief.');
    expect(prisma.review.update.mock.calls[0][0].data.response).toBe('Thanks — good brief.');
  });

  it('does not let anyone else reply', async () => {
    const { service } = makeService({ review });
    await expect(service.respond('rev-1', BRAND, 'no')).rejects.toThrow(ForbiddenException);
  });

  it('refuses a second reply', async () => {
    const { service } = makeService({ review: { ...review, response: 'already said' } });
    await expect(service.respond('rev-1', CREATOR, 'again')).rejects.toThrow('already replied');
  });

  it('refuses an empty reply', async () => {
    const { service } = makeService({ review });
    await expect(service.respond('rev-1', CREATOR, '   ')).rejects.toThrow(BadRequestException);
  });
});

describe('eligibility proves money moved', () => {
  /**
   * Asserted as a rule, not as a query shape.
   *
   * This used to read `where.status` straight off the mock call and compare it
   * to RELEASED, which pinned the predicate's *structure* rather than its
   * meaning — so it passed happily while a paid-then-cancelled deal was being
   * turned away, and it would have had to be rewritten by anyone fixing that.
   * A test that has to change when a bug is fixed is describing the bug.
   */
  const states = () => {
    const { service, prisma } = makeService();
    return { service, prisma, run: () => service.eligibility('camp-1', BRAND) };
  };

  /** The OR-list the query was built from, whatever it is nested inside. */
  const predicate = (prisma: any) => {
    const where = prisma.escrow.findFirst.mock.calls[0][0].where;
    return (where.AND?.[0]?.OR ?? [where]) as Record<string, unknown>[];
  };

  it('accepts a deal that was released', async () => {
    const { prisma, run } = states();
    await run();
    expect(predicate(prisma)).toContainEqual({ status: EscrowStatus.RELEASED });
  });

  it('accepts a cancelled deal only when money reached the creator', async () => {
    const { prisma, run } = states();
    await run();
    expect(predicate(prisma)).toContainEqual({
      status: EscrowStatus.CANCELLED,
      releasedAmount: { gt: 0 },
    });
  });

  it('asks for nothing else', async () => {
    // Funding, approval, contract acceptance and a cancellation proposal are
    // all things that happen without anyone being paid. None of them count.
    const { prisma, run } = states();
    await run();
    expect(predicate(prisma)).toHaveLength(2);
  });

  it('does not require a released amount on a RELEASED escrow', async () => {
    // A dispute resolved for the creator sets RELEASED and writes `releasedAt`
    // but never `releasedAmount`. Adding the condition here would have made
    // every dispute-resolved deal unreviewable.
    const { prisma, run } = states();
    await run();
    const released = predicate(prisma).find((c) => c.status === EscrowStatus.RELEASED);
    expect(released).not.toHaveProperty('releasedAmount');
  });

  it('still requires the caller to be one of the two parties', async () => {
    const { prisma, run } = states();
    await run();
    const where = prisma.escrow.findFirst.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ brandId: BRAND }, { creatorId: BRAND }]);
    expect(where.campaignId).toBe('camp-1');
  });
});

/**
 * The cached score.
 *
 * `CreatorProfile.trustScore` is what Discover sorts on and what the "Trusted
 * Creator" badge reads, and nothing had ever written it — every creator sat at
 * the default 50, so the ranking ordered nothing and the badge was unreachable.
 */
describe('the cached score follows the review', () => {
  it('refreshes the reviewed creator, not the reviewer', async () => {
    const { service, reputation } = makeService();
    await service.create('camp-1', BRAND, good);
    expect(reputation.refresh).toHaveBeenCalledWith(CREATOR);
    expect(reputation.refresh).not.toHaveBeenCalledWith(BRAND);
  });

  it('still returns the review when the cache cannot be written', async () => {
    // The score is derived; a stale cache costs an ordering, never a review.
    const { service, reputation } = makeService();
    reputation.refresh.mockRejectedValue(new Error('database went away'));
    await expect(service.create('camp-1', BRAND, good)).resolves.toBeDefined();
  });
});

/**
 * `review.created` tells the person reviewed. The one reply they are allowed
 * said nothing back — and a reply is what keeps a one-sided record fair, which
 * it cannot do if the other side never learns it exists.
 */
describe('answering a review', () => {
  it('tells the reviewer they were answered', async () => {
    const { service, notifier } = makeService({
      review: { id: 'rev-1', revieweeId: CREATOR, reviewerId: BRAND, campaignId: 'camp-1', response: '' },
    });
    await service.respond('rev-1', CREATOR, 'Thanks — good brief.');

    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: BRAND, key: 'review.responded:rev-1' }),
    );
  });
});
