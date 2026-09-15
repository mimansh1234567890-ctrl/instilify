import { NotFoundException } from '@nestjs/common';

import { CrmService } from '../crm.service';

/**
 * A deal may point at a contact, and an activity at a contact and a deal. Both
 * ids arrive in the request body, and both used to be written onto the new row
 * exactly as sent.
 *
 * `ownerId` on that row is the caller, so every later query passed — and both
 * list endpoints join the linked record in: `listDeals` includes the contact's
 * name, email and avatar, `listActivities` the deal's title. Posting a deal
 * against someone else's contact id therefore put that person's name and email
 * on the caller's own screen, with no access to their account needed.
 *
 * The ids are now checked against the caller before they are written.
 */

const ME = 'user-me';
const SOMEONE_ELSE = 'user-other';

type Contact = { id: string; ownerId: string; deletedAt: Date | null };
type Deal = { id: string; ownerId: string };

const MY_CONTACT: Contact = { id: 'ct-mine', ownerId: ME, deletedAt: null };
const THEIR_CONTACT: Contact = { id: 'ct-theirs', ownerId: SOMEONE_ELSE, deletedAt: null };
const MY_DEAL: Deal = { id: 'dl-mine', ownerId: ME };
const THEIR_DEAL: Deal = { id: 'dl-theirs', ownerId: SOMEONE_ELSE };

const CONTACTS = [MY_CONTACT, THEIR_CONTACT, { id: 'ct-binned', ownerId: ME, deletedAt: new Date() }];
const DEALS = [MY_DEAL, THEIR_DEAL];

/**
 * `findFirst` here honours the `where` it is handed rather than returning a
 * fixed row, so dropping the ownership check fails these tests instead of
 * passing on a mock that never disagreed.
 */
function makeService() {
  const matches = (row: any, where: any) =>
    Object.entries(where).every(([key, value]) =>
      value === null ? row[key] === null : row[key] === value,
    );

  const prisma = {
    crmContact: {
      findFirst: jest.fn(({ where }: any) =>
        Promise.resolve(CONTACTS.find((c) => matches(c, where)) ?? null),
      ),
    },
    crmDeal: {
      findFirst: jest.fn(({ where }: any) => Promise.resolve(DEALS.find((d) => matches(d, where)) ?? null)),
      create: jest.fn(({ data }: any) => Promise.resolve({ id: 'dl-new', ...data })),
    },
    crmActivity: {
      create: jest.fn(({ data }: any) => Promise.resolve({ id: 'ac-new', ...data })),
    },
  };
  const audit = { record: jest.fn(), recordIn: jest.fn() };
  return { service: new CrmService(prisma as never, audit as never), prisma };
}

const deal = (contactId?: string) => ({ title: 'A deal', contactId });
const activity = (links: { contactId?: string; dealId?: string }) => ({
  type: 'note',
  title: 'A note',
  ...links,
});

describe('creating a deal', () => {
  it('links a contact the caller owns', async () => {
    const { service, prisma } = makeService();
    await service.createDeal(ME, null, deal(MY_CONTACT.id));
    expect(prisma.crmDeal.create.mock.calls[0][0].data.contactId).toBe(MY_CONTACT.id);
  });

  it("REFUSES SOMEONE ELSE'S CONTACT — listDeals joins the contact's name and email in", async () => {
    const { service, prisma } = makeService();
    await expect(service.createDeal(ME, null, deal(THEIR_CONTACT.id))).rejects.toThrow(NotFoundException);
    expect(prisma.crmDeal.create).not.toHaveBeenCalled();
  });

  it('refuses a contact the owner has since binned', async () => {
    const { service } = makeService();
    await expect(service.createDeal(ME, null, deal('ct-binned'))).rejects.toThrow(NotFoundException);
  });

  it('refuses an id that matches nothing, telling the two cases apart to nobody', async () => {
    const { service } = makeService();
    await expect(service.createDeal(ME, null, deal('ct-nonexistent'))).rejects.toThrow(
      new NotFoundException('Contact not found').message,
    );
    // The same message as a contact that exists and belongs to someone else:
    // an id the caller may not see is not confirmed to exist.
    await expect(service.createDeal(ME, null, deal(THEIR_CONTACT.id))).rejects.toThrow(
      new NotFoundException('Contact not found').message,
    );
  });

  it('still creates an unlinked deal, which is the common case', async () => {
    const { service, prisma } = makeService();
    await service.createDeal(ME, null, deal(undefined));
    expect(prisma.crmDeal.create).toHaveBeenCalled();
    expect(prisma.crmContact.findFirst).not.toHaveBeenCalled();
  });
});

describe('creating an activity', () => {
  it('links a contact and a deal the caller owns', async () => {
    const { service, prisma } = makeService();
    await service.createActivity(ME, activity({ contactId: MY_CONTACT.id, dealId: MY_DEAL.id }));
    const { data } = prisma.crmActivity.create.mock.calls[0][0];
    expect([data.contactId, data.dealId]).toEqual([MY_CONTACT.id, MY_DEAL.id]);
  });

  it("REFUSES SOMEONE ELSE'S DEAL — listActivities joins the deal's title in", async () => {
    const { service, prisma } = makeService();
    await expect(service.createActivity(ME, activity({ dealId: THEIR_DEAL.id }))).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.crmActivity.create).not.toHaveBeenCalled();
  });

  it("refuses someone else's contact", async () => {
    const { service, prisma } = makeService();
    await expect(service.createActivity(ME, activity({ contactId: THEIR_CONTACT.id }))).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.crmActivity.create).not.toHaveBeenCalled();
  });

  it('refuses when only one of the two links is foreign', async () => {
    const { service, prisma } = makeService();
    await expect(
      service.createActivity(ME, activity({ contactId: MY_CONTACT.id, dealId: THEIR_DEAL.id })),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.crmActivity.create).not.toHaveBeenCalled();
  });

  it('still creates an unlinked activity', async () => {
    const { service, prisma } = makeService();
    await service.createActivity(ME, activity({}));
    expect(prisma.crmActivity.create).toHaveBeenCalled();
  });
});
