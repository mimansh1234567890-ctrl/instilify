import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TrackingService } from '../tracking.service';

/**
 * Tracking logic focuses on attribution integrity: short codes are collision-resistant,
 * IPs are hashed, duplicate clicks are ignored, and duplicate conversions are dropped.
 */
function makeService(opts: {
  link?: unknown;
  campaign?: unknown;
  application?: unknown;
  recentClick?: unknown;
  createError?: any;
} = {}) {
  const prisma = {
    campaign: { findUnique: jest.fn().mockResolvedValue(opts.campaign ?? null) },
    campaignApplication: { findFirst: jest.fn().mockResolvedValue(opts.application ?? null) },
    trackingLink: {
      findUnique: jest.fn().mockImplementation(({ where }) => {
        if (where.shortCode === 'collision') return Promise.resolve({ id: 'exists' });
        return Promise.resolve(opts.link ?? null);
      }),
      create: jest.fn().mockImplementation(({ data }) => {
        if (opts.createError) return Promise.reject(opts.createError);
        return Promise.resolve({ id: 'link-1', ...data, createdAt: new Date() });
      }),
      update: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
    },
    linkClick: {
      findFirst: jest.fn().mockResolvedValue(opts.recentClick ?? null),
      create: jest.fn().mockResolvedValue({ id: 'click-1' }),
    },
    conversion: {
      create: jest.fn().mockImplementation(({ data }) => {
        if (opts.createError) return Promise.reject(opts.createError);
        return Promise.resolve({ id: 'conv-1', ...data });
      }),
    },
    $transaction: jest.fn().mockImplementation((args) => Promise.all(args)),
  };

  const audit = { record: jest.fn() };
  return { service: new TrackingService(prisma as any, audit as any), prisma, audit };
}

describe('TrackingService', () => {
  describe('createLink', () => {
    it('creates a link for an accepted creator', async () => {
      const { service, prisma } = makeService({
        campaign: { id: 'c1', brandId: 'b1', title: 'Test Campaign' },
        application: { id: 'app1' },
      });

      const result = await service.createLink({
        campaignId: 'c1',
        creatorId: 'user1',
        destinationUrl: 'https://example.com/shop',
        requesterId: 'user1',
      });

      expect(result.shortCode).toHaveLength(8);
      expect(result.destinationUrl).toBe('https://example.com/shop');
      expect(result.conversionApiKey).toBeDefined();
      expect(prisma.trackingLink.create).toHaveBeenCalled();
    });

    it('rejects creation if requester is not brand and not the creator', async () => {
      const { service } = makeService({
        campaign: { id: 'c1', brandId: 'b1', title: 'Test' },
      });

      await expect(
        service.createLink({
          campaignId: 'c1',
          creatorId: 'user1',
          destinationUrl: 'https://example.com',
          requesterId: 'random-user',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects creation if creator is not accepted on campaign', async () => {
      const { service } = makeService({
        campaign: { id: 'c1', brandId: 'b1', title: 'Test' },
        application: null,
      });

      await expect(
        service.createLink({
          campaignId: 'c1',
          creatorId: 'user1',
          destinationUrl: 'https://example.com',
          requesterId: 'user1',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('recordClick', () => {
    it('ignores bot user agents silently', async () => {
      const { service, prisma } = makeService();
      await service.recordClick('link1', '1.2.3.4', 'Googlebot/2.1', 'ref');
      expect(prisma.linkClick.create).not.toHaveBeenCalled();
    });

    it('records a unique click', async () => {
      const { service, prisma } = makeService({ recentClick: null });
      await service.recordClick('link1', '1.2.3.4', 'Mozilla/5.0', 'ref');

      expect(prisma.linkClick.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isUnique: true, trackingLinkId: 'link1' }),
        }),
      );
      expect(prisma.trackingLink.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { totalClicks: { increment: 1 }, uniqueClicks: { increment: 1 } },
        }),
      );
    });

    it('records a non-unique click if IP was seen recently', async () => {
      const { service, prisma } = makeService({ recentClick: { id: 'click-old' } });
      await service.recordClick('link1', '1.2.3.4', 'Mozilla/5.0', 'ref');

      expect(prisma.linkClick.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isUnique: false }),
        }),
      );
      expect(prisma.trackingLink.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { totalClicks: { increment: 1 } },
        }),
      );
    });
  });

  describe('recordConversion', () => {
    it('records a valid conversion', async () => {
      const { service, prisma } = makeService({
        link: { id: 'link1', conversionApiKey: 'key-123', active: true },
      });

      const result = await service.recordConversion({
        shortCode: 'abc',
        apiKey: 'key-123',
        externalId: 'order-1',
        type: 'SALE',
        revenuePaise: 50000,
      });

      expect(result.recorded).toBe(true);
      expect(prisma.conversion.create).toHaveBeenCalled();
      expect(prisma.trackingLink.update).toHaveBeenCalled();
    });

    it('rejects invalid API key', async () => {
      const { service } = makeService({
        link: { id: 'link1', conversionApiKey: 'key-123', active: true },
      });

      await expect(
        service.recordConversion({
          shortCode: 'abc',
          apiKey: 'wrong-key',
          externalId: 'order-1',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('handles idempotent replays gracefully', async () => {
      const { service } = makeService({
        link: { id: 'link1', conversionApiKey: 'key-123', active: true },
        createError: { code: 'P2002' },
      });

      const result = await service.recordConversion({
        shortCode: 'abc',
        apiKey: 'key-123',
        externalId: 'order-1',
      });

      expect(result.recorded).toBe(false);
      expect(result.reason).toBe('duplicate');
    });
  });
});
