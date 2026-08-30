import { NotFoundException } from '@nestjs/common';

import { SavedService } from '../saved.service';

/**
 * Keeping a campaign to look at again.
 *
 * The marketplace had a bookmark control, a Saved screen and a `GET /saved`
 * endpoint returning a hardcoded empty array, with nowhere to put a row: the
 * control kept a Set in React state and the screen read `res.items`, a key that
 * response never had. Nothing in the chain survived a reload.
 */
function makeService(campaignExists = true) {
  const prisma = {
    campaign: { findFirst: jest.fn().mockResolvedValue(campaignExists ? { id: 'c1' } : null) },
    savedCampaign: {
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  return { service: new SavedService(prisma as never), prisma };
}

describe('saved campaigns', () => {
  it('saving twice is the same save', async () => {
    const { service, prisma } = makeService();

    await service.save('u1', 'c1');
    await service.save('u1', 'c1');

    // An upsert on the unique pair, so the second call cannot make a second row.
    expect(prisma.savedCampaign.upsert).toHaveBeenCalledTimes(2);
    const args = prisma.savedCampaign.upsert.mock.calls[0][0] as any;
    expect(args.where).toEqual({ userId_campaignId: { userId: 'u1', campaignId: 'c1' } });
    expect(args.update).toEqual({});
  });

  it('refuses to save a campaign that does not exist', async () => {
    const { service, prisma } = makeService(false);

    await expect(service.save('u1', 'nope')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.savedCampaign.upsert).not.toHaveBeenCalled();
  });

  it('unsaving something that was never saved is not an error', async () => {
    const { service, prisma } = makeService();

    await expect(service.unsave('u1', 'c1')).resolves.toEqual({ saved: false });
    // deleteMany, not delete: the end state is what matters, not whether a row was there.
    expect(prisma.savedCampaign.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', campaignId: 'c1' },
    });
  });

  it('only ever reads and writes this user', async () => {
    const { service, prisma } = makeService();

    await service.list('u1');
    await service.unsave('u1', 'c1');

    expect((prisma.savedCampaign.findMany.mock.calls[0][0] as any).where).toEqual({ userId: 'u1' });
    expect((prisma.savedCampaign.deleteMany.mock.calls[0][0] as any).where.userId).toBe('u1');
  });
});
