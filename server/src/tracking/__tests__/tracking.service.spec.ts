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

    /**
     * `new URL(...)` answers "is this a URL", which is not the question.
     *
     * Every one of these parses. `javascript:` and `data:` are stored and then
     * handed to whatever renders a link's destination, and an `http(s)` host
     * anybody chooses turns `instilify.com/t/XXXXXXXX` into a redirect to it —
     * on the one domain this product asks creators to post in public.
     */
    it('refuses a destination that is not a web address', async () => {
      const hostile = [
        'javascript:alert(document.cookie)',
        'JaVaScRiPt:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'file:///etc/passwd',
        'vbscript:msgbox(1)',
        'ftp://example.com/x',
      ];

      for (const destinationUrl of hostile) {
        const { service, prisma } = makeService({
          campaign: { id: 'c1', brandId: 'b1', title: 'Test' },
          application: { id: 'app1' },
        });
        await expect(
          service.createLink({ campaignId: 'c1', creatorId: 'user1', destinationUrl, requesterId: 'user1' }),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.trackingLink.create).not.toHaveBeenCalled();
      }
    });

    it('refuses a destination carrying credentials, which is what a phishing link looks like', async () => {
      const { service } = makeService({
        campaign: { id: 'c1', brandId: 'b1', title: 'Test' },
        application: { id: 'app1' },
      });
      await expect(
        service.createLink({
          campaignId: 'c1',
          creatorId: 'user1',
          destinationUrl: 'https://instilify.com@evil.example/login',
          requesterId: 'user1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('still takes an ordinary http address, so the rule is not simply refusing everything', async () => {
      const { service } = makeService({
        campaign: { id: 'c1', brandId: 'b1', title: 'Test' },
        application: { id: 'app1' },
      });
      const link = await service.createLink({
        campaignId: 'c1',
        creatorId: 'user1',
        destinationUrl: 'http://shop.example.co.in/product?id=7#top',
        requesterId: 'user1',
      });
      expect(link.destinationUrl).toBe('http://shop.example.co.in/product?id=7#top');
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

  describe('resolveLink', () => {
    /**
     * The rows already in the table were written before the rule existed, and
     * this is the method whose return value reaches `res.redirect`.
     */
    it('treats a stored destination that is not a web address as no link at all', async () => {
      const { service } = makeService({
        link: {
          id: 'l1',
          destinationUrl: 'javascript:alert(1)',
          active: true,
          expiresAt: null,
          utmSource: null,
          utmMedium: null,
          utmCampaign: null,
        },
      });
      await expect(service.resolveLink('abc12345')).resolves.toBeNull();
    });

    it('still resolves an ordinary link and carries its UTM parameters', async () => {
      const { service } = makeService({
        link: {
          id: 'l1',
          destinationUrl: 'https://shop.example.com/p/1',
          active: true,
          expiresAt: null,
          utmSource: 'instilify',
          utmMedium: 'creator',
          utmCampaign: 'diwali',
        },
      });
      const out = await service.resolveLink('abc12345');
      expect(out).not.toBeNull();
      expect(out!.url).toContain('utm_source=instilify');
      expect(out!.url).toContain('utm_campaign=diwali');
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

/**
 * The conversion key guard has to refuse a missing key, not match one.
 *
 * `conversionApiKey` is nullable in the schema. `Buffer.from(null ?? '')` is
 * empty; a caller who sends no `X-Tracking-Key` header supplies an empty buffer
 * too; and `timingSafeEqual` of two empty buffers returns **true**. A link with
 * no key would therefore have accepted a conversion from anyone able to read
 * the short code — which is printed in the creator's bio — and a conversion
 * creates a commission accrual, so the key guards money.
 *
 * No row can be null through today's code: the column has been nullable since
 * the table was created and `createLink` always generates a key. That is a
 * property of the code rather than of the schema, which is exactly why the
 * guard should not rest on it. `metrics.controller.ts` already refuses rather
 * than comparing when its own token is unset.
 */
describe('a conversion key that is not there', () => {
  const link = (conversionApiKey: string | null) => ({
    id: 'link-1',
    conversionApiKey,
    active: true,
  });

  it('refuses a link with no key even when no header is sent', async () => {
    const { service, prisma } = makeService({ link: link(null) });

    await expect(
      service.recordConversion({ shortCode: 'abc', apiKey: '', externalId: 'order-1' }),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.conversion.create).not.toHaveBeenCalled();
  });

  it('refuses a link with no key when a header is sent too', async () => {
    const { service, prisma } = makeService({ link: link(null) });

    await expect(
      service.recordConversion({ shortCode: 'abc', apiKey: 'guessed', externalId: 'order-1' }),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.conversion.create).not.toHaveBeenCalled();
  });

  it('refuses an empty header against a real key', async () => {
    const { service, prisma } = makeService({ link: link('real-key') });

    await expect(
      service.recordConversion({ shortCode: 'abc', apiKey: '', externalId: 'order-1' }),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.conversion.create).not.toHaveBeenCalled();
  });

  it('says the same thing however the key is wrong, so nothing leaks which side was missing', async () => {
    const { service } = makeService({ link: link(null) });
    const noKey = await service
      .recordConversion({ shortCode: 'abc', apiKey: '', externalId: 'o' })
      .catch((e) => e.message);
    const { service: s2 } = makeService({ link: link('real-key') });
    const wrongKey = await s2
      .recordConversion({ shortCode: 'abc', apiKey: 'nope', externalId: 'o' })
      .catch((e) => e.message);

    expect(noKey).toBe(wrongKey);
  });

  it('still accepts the right key', async () => {
    const { service, prisma } = makeService({ link: link('real-key') });

    await service.recordConversion({ shortCode: 'abc', apiKey: 'real-key', externalId: 'order-1' });

    expect(prisma.conversion.create).toHaveBeenCalled();
  });
});
