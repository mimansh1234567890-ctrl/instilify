import { NotFoundException } from '@nestjs/common';

import { AnalyticsService } from '../../analytics/analytics.service';
import { CampaignsService } from '../../campaigns/campaigns.service';
import { ChatService } from '../../chat/chat.service';
import { UsersService } from '../../users/users.service';

/**
 * Object-level authorization, pinned in one place.
 *
 * Each case here was a live hole found by scanning the API for handlers that
 * took an id from the request and never asked whether the caller was entitled
 * to that object. They share a shape — the route guard proves *who you are*
 * and nothing then checks *what you may touch* — so they are tested together.
 */

const OWNER = 'user-owner';
const OUTSIDER = 'user-outsider';

describe('chat is closed to non-members', () => {
  function makeChat(member: unknown, blocked = false) {
    const prisma = {
      conversationMember: {
        findFirst: jest.fn().mockResolvedValue(member),
        // Everyone else in the thread, whom sendMessage checks for a block.
        findMany: jest.fn().mockResolvedValue([{ userId: OUTSIDER }]),
      },
      message: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
      conversation: { update: jest.fn() },
      $transaction: jest.fn().mockResolvedValue([{ id: 'm-1' }]),
    };
    const safety = { blockExistsBetween: jest.fn().mockResolvedValue(blocked) };
    return { service: new ChatService(prisma as never, safety as never), prisma, safety };
  }

  it('refuses to page through a conversation the caller is not in', async () => {
    const { service, prisma } = makeChat(null);
    await expect(service.getMessages('convo-1', OUTSIDER)).rejects.toThrow(NotFoundException);
    expect(prisma.message.findMany).not.toHaveBeenCalled();
  });

  it('refuses to post into one either', async () => {
    const { service, prisma } = makeChat(null);
    await expect(service.sendMessage('convo-1', OUTSIDER, 'hello')).rejects.toThrow(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('still lets a member read and write', async () => {
    const { service } = makeChat({ id: 'cm-1' });
    await expect(service.getMessages('convo-1', OWNER)).resolves.toEqual([]);
    await expect(service.sendMessage('convo-1', OWNER, 'hello')).resolves.toBeTruthy();
  });

  /**
   * Membership is not the last word: a block stops a message inside a thread
   * both people already belong to.
   *
   * This is the case that matters. Conversations almost always predate the
   * block, and `getOrCreateConversation` hands an existing one back without
   * asking anything — so a block enforced only at the opening would work on
   * strangers and do nothing about the person actually being blocked.
   */
  it('refuses a message into a thread where somebody has blocked somebody', async () => {
    const { service, prisma } = makeChat({ id: 'cm-1' }, true);
    await expect(service.sendMessage('convo-1', OWNER, 'hello')).rejects.toThrow(
      /turned off/i,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('says the same thing whichever way the block runs', async () => {
    // The blocked person must not learn that they were blocked — that is a
    // notification the blocker did not choose to send.
    const { service } = makeChat({ id: 'cm-1' }, true);
    await expect(service.sendMessage('convo-1', OWNER, 'hi')).rejects.toThrow(
      'Messages between you and this account are turned off.',
    );
    await expect(service.sendMessage('convo-1', OUTSIDER, 'hi')).rejects.toThrow(
      'Messages between you and this account are turned off.',
    );
  });
});

describe('profile updates cannot set fields the user does not own', () => {
  function makeUsers() {
    const prisma = {
      user: {
        update: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({ id: OWNER, passwordHash: 'secret-hash', ...data }),
        ),
      },
      creatorProfile: { upsert: jest.fn().mockImplementation(({ update }) => Promise.resolve(update)) },
    };
    return { service: new UsersService(prisma as never), prisma };
  }

  it('drops role and passwordHash from a profile update', async () => {
    const { service, prisma } = makeUsers();
    await service.updateProfile(OWNER, {
      name: 'Real Name',
      role: 'ADMIN',
      passwordHash: 'attacker-chosen',
      email: 'attacker@example.com',
    });
    const written = prisma.user.update.mock.calls[0][0].data;
    expect(written).toEqual({ name: 'Real Name' });
  });

  it('does not return the password hash it just read back', async () => {
    const { service } = makeUsers();
    const result = await service.updateProfile(OWNER, { name: 'Real Name' });
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('drops unlisted fields from a creator profile too', async () => {
    const { service, prisma } = makeUsers();
    await service.updateCreatorProfile(OWNER, { niche: 'fitness', verified: true, rating: 5 });
    expect(prisma.creatorProfile.upsert.mock.calls[0][0].update).toEqual({ niche: 'fitness' });
  });
});

describe('campaigns', () => {
  const campaign = {
    id: 'camp-1',
    brandId: OWNER,
    applications: [
      { id: 'app-1', creatorId: 'creator-1' },
      { id: 'app-2', creatorId: 'creator-2' },
    ],
    escrows: [{ id: 'esc-1', amount: 5000000n }],
    milestones: [
      { id: 'ms-1', creatorId: 'creator-1', deliverableUrl: 'https://private/asset.mp4' },
      { id: 'ms-2', creatorId: 'creator-2', deliverableUrl: 'https://private/other.mp4' },
    ],
  };

  function makeCampaigns() {
    const prisma = {
      campaign: {
        findUnique: jest.fn().mockResolvedValue(campaign),
        update: jest.fn().mockImplementation(({ data }) => Promise.resolve(data)),
      },
    };
    const audit = { record: jest.fn().mockResolvedValue(undefined), recordIn: jest.fn().mockResolvedValue(undefined) };
    const notifier = { notify: jest.fn().mockResolvedValue(undefined), counterpartyOf: jest.fn() };
    return { service: new CampaignsService(prisma as never, audit as never, notifier as never), prisma };
  }

  it('shows the owning brand everything', async () => {
    const { service } = makeCampaigns();
    const seen = await service.findById('camp-1', OWNER);
    expect(seen.applications).toHaveLength(2);
    expect(seen.escrows).toHaveLength(1);
    expect(seen.milestones).toHaveLength(2);
  });

  it('hides milestones — amounts, stage and deliverable URLs — from an outsider', async () => {
    // Found by the red team: applications and escrows were scoped and
    // milestones were not, so any authenticated caller with a campaign id read
    // a competitor's deliverable URL.
    const { service } = makeCampaigns();
    const seen = await service.findById('camp-1', OUTSIDER);
    expect(seen.milestones).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain('private/asset.mp4');
  });

  it('shows a creator only their own milestone', async () => {
    const { service } = makeCampaigns();
    const seen = await service.findById('camp-1', 'creator-1');
    expect(seen.milestones.map((m: { id: string }) => m.id)).toEqual(['ms-1']);
  });

  it('hides other applicants and the escrow position from everyone else', async () => {
    const { service } = makeCampaigns();
    const seen = await service.findById('camp-1', 'creator-1');
    expect(seen.applications.map((a: { id: string }) => a.id)).toEqual(['app-1']);
    expect(seen.escrows).toEqual([]);
  });

  it('will not let an update reassign the campaign to another brand', async () => {
    const { service, prisma } = makeCampaigns();
    await service.update('camp-1', OWNER, { title: 'New title', brandId: OUTSIDER, acceptedCount: 99 });
    expect(prisma.campaign.update.mock.calls[0][0].data).toEqual({ title: 'New title' });
  });
});

describe('campaign analytics', () => {
  function makeAnalytics() {
    const prisma = {
      campaign: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'camp-1',
          brandId: OWNER,
          applications: [],
          milestones: [],
          escrows: [],
        }),
      },
    };
    return { service: new AnalyticsService(prisma as never), prisma };
  }

  it('gives nothing to anyone but the owning brand', async () => {
    const { service } = makeAnalytics();
    await expect(service.getCampaignAnalytics('camp-1', OUTSIDER)).resolves.toBeNull();
    await expect(service.getCampaignAnalytics('camp-1', OWNER)).resolves.toBeTruthy();
  });
});
