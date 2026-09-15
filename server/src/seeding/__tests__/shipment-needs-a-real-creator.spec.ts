import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ApplicationStatus } from '@prisma/client';

import { ShippingService } from '../shipping.service';

/**
 * Asking for a shipment is asking somebody for their home address.
 *
 * The creator sees a shipment waiting on their side and is prompted to supply
 * one. `requestAddress` checked that the campaign belonged to the caller, and
 * then wrote whatever `creatorId` the request body carried — so a brand account
 * could name any user on the platform and put that prompt in front of them,
 * under a campaign they had never applied to.
 *
 * The bar is an application in ACCEPTED or COMPLETED: both mean the creator
 * agreed to work on this campaign. Pending and shortlisted are not agreement,
 * and product seeding is the case where the parcel follows the deal.
 */

const BRAND = 'brand-1';
const CREATOR = 'creator-1';
const CAMPAIGN = 'camp-1';

const PRODUCT = { name: 'A tub of protein', quantity: 1 };

function build(opts: { application?: { id: string } | null; campaign?: any } = {}) {
  const prisma = {
    campaign: {
      findUnique: jest.fn().mockResolvedValue(
        opts.campaign === undefined
          ? { id: CAMPAIGN, brandId: BRAND, type: 'PRODUCT_SEEDING' }
          : opts.campaign,
      ),
    },
    campaignApplication: {
      findFirst: jest.fn().mockResolvedValue(
        opts.application === undefined ? { id: 'app-1' } : opts.application,
      ),
    },
    shipment: {
      create: jest.fn(({ data }: any) => Promise.resolve({ id: 'shp-1', ...data })),
    },
  };
  const audit = { record: jest.fn(), recordIn: jest.fn() };
  const config = { get: jest.fn().mockReturnValue(undefined) };
  return {
    service: new ShippingService(prisma as never, config as never, audit as never),
    prisma,
    audit,
  };
}

describe('asking a creator for a shipping address', () => {
  it('works for a creator who was accepted onto the campaign', async () => {
    const { service, prisma } = build();

    const shipment = await service.requestAddress(CAMPAIGN, BRAND, CREATOR, PRODUCT);

    expect(shipment.creatorId).toBe(CREATOR);
    expect(prisma.campaignApplication.findFirst.mock.calls[0][0].where).toMatchObject({
      campaignId: CAMPAIGN,
      creatorId: CREATOR,
      status: { in: [ApplicationStatus.ACCEPTED, ApplicationStatus.COMPLETED] },
    });
  });

  it('REFUSES A CREATOR WHO IS NOT ON THE CAMPAIGN — the endpoint prompts them for their address', async () => {
    const { service, prisma } = build({ application: null });

    await expect(service.requestAddress(CAMPAIGN, BRAND, 'someone-else', PRODUCT)).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.shipment.create).not.toHaveBeenCalled();
  });

  it('checks the creator against this campaign, not against campaigns in general', async () => {
    const { service, prisma } = build();
    await service.requestAddress(CAMPAIGN, BRAND, CREATOR, PRODUCT);

    // An accepted application on some *other* campaign of the brand's would not
    // be agreement to receive this product.
    expect(prisma.campaignApplication.findFirst.mock.calls[0][0].where.campaignId).toBe(CAMPAIGN);
  });

  it('still refuses a campaign belonging to someone else, before it looks at anything', async () => {
    const { service, prisma } = build({
      campaign: { id: CAMPAIGN, brandId: 'another-brand', type: 'PRODUCT_SEEDING' },
    });

    await expect(service.requestAddress(CAMPAIGN, BRAND, CREATOR, PRODUCT)).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.campaignApplication.findFirst).not.toHaveBeenCalled();
  });

  it('still refuses a campaign that does not ship anything', async () => {
    const { service, prisma } = build({
      campaign: { id: CAMPAIGN, brandId: BRAND, type: 'SPONSORED_POST' },
    });

    await expect(service.requestAddress(CAMPAIGN, BRAND, CREATOR, PRODUCT)).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.shipment.create).not.toHaveBeenCalled();
  });

  it('keeps the address out of the audit log, which records the product instead', async () => {
    const { service, audit } = build();

    await service.requestAddress(CAMPAIGN, BRAND, CREATOR, PRODUCT);

    const [entry] = audit.record.mock.calls[0];
    expect(entry.metadata).toEqual({ campaignId: CAMPAIGN, creatorId: CREATOR, product: PRODUCT.name });
  });
});
