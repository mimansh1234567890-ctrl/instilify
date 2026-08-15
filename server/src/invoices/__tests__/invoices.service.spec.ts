import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InvoiceStatus } from '@prisma/client';

import { InvoicesService } from '../invoices.service';

/**
 * The invoice is the document a creator gets paid against, so the arithmetic
 * and the who-can-do-what both matter. Totals are computed server-side
 * precisely so a client cannot post line items worth ₹50,000 with a total
 * of ₹1.
 */

const ISSUER = 'creator-1';
const RECIPIENT = 'brand-1';
const STRANGER = 'someone-else';

function makeService(
  opts: {
    invoice?: unknown;
    recipientExists?: boolean;
    count?: number;
    /** The campaign an invoice is being attached to, or null if it does not exist. */
    campaign?: { brandId: string } | null;
    /** An ACCEPTED application tying one of the parties to that campaign. */
    application?: unknown;
  } = {},
) {
  const prisma = {
    invoice: {
      findUnique: jest.fn().mockResolvedValue(opts.invoice ?? null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'inv-1', ...data })),
      update: jest.fn().mockResolvedValue({}),
      count: jest.fn().mockResolvedValue(opts.count ?? 0),
    },
    user: {
      findUnique: jest.fn().mockResolvedValue(opts.recipientExists === false ? null : { id: RECIPIENT }),
    },
    campaign: {
      findUnique: jest.fn().mockResolvedValue(opts.campaign === undefined ? null : opts.campaign),
    },
    campaignApplication: {
      findFirst: jest.fn().mockResolvedValue(opts.application ?? null),
    },
  };
  return { service: new InvoicesService(prisma as never), prisma };
}

// Rates are paise: 25000 paise = ₹250.
const items = [{ description: 'Reel production', qty: 2, rate: 25000 }];

describe('create', () => {
  it('computes the total from the line items, ignoring anything the client sends', async () => {
    const { service } = makeService();
    const inv = await service.create(ISSUER, { toUserId: RECIPIENT, lineItems: items });
    // 2 x 25000 = 50000, +18% GST = 59000
    expect(inv.subtotal).toBe(50000n);
    expect(inv.taxAmount).toBe(9000n);
    expect(inv.total).toBe(59000n);
  });

  it('applies the discount before tax, not after', async () => {
    const { service } = makeService();
    const inv = await service.create(ISSUER, { toUserId: RECIPIENT, lineItems: items, discount: 10000 });
    // (50000 - 10000) x 1.18 = 47200
    expect(inv.taxAmount).toBe(7200n);
    expect(inv.total).toBe(47200n);
  });

  it('refuses a discount larger than the subtotal', async () => {
    const { service } = makeService();
    await expect(
      service.create(ISSUER, { toUserId: RECIPIENT, lineItems: items, discount: 999999 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('refuses an empty invoice', async () => {
    const { service } = makeService();
    await expect(service.create(ISSUER, { toUserId: RECIPIENT, lineItems: [] })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses zero or negative quantities and negative rates', async () => {
    const { service } = makeService();
    await expect(
      service.create(ISSUER, { toUserId: RECIPIENT, lineItems: [{ description: 'x', qty: 0, rate: 100 }] }),
    ).rejects.toThrow(/Quantity/);
    await expect(
      service.create(ISSUER, { toUserId: RECIPIENT, lineItems: [{ description: 'x', qty: 1, rate: -5 }] }),
    ).rejects.toThrow(/Rate/);
  });

  it('refuses an invoice to yourself', async () => {
    const { service } = makeService();
    await expect(service.create(ISSUER, { toUserId: ISSUER, lineItems: items })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('404s when the recipient does not exist', async () => {
    const { service } = makeService({ recipientExists: false });
    await expect(service.create(ISSUER, { toUserId: 'ghost', lineItems: items })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('numbers invoices sequentially within the year', async () => {
    const year = new Date().getFullYear();
    const { service } = makeService({ count: 41 });
    const inv = await service.create(ISSUER, { toUserId: RECIPIENT, lineItems: items });
    expect(inv.number).toBe(`INV-${year}-0042`);
  });

  it('starts as a draft, not as sent', async () => {
    const { service } = makeService();
    const inv = await service.create(ISSUER, { toUserId: RECIPIENT, lineItems: items });
    expect(inv.status).toBe(InvoiceStatus.DRAFT);
  });
});

describe('findById', () => {
  const invoice = { id: 'inv-1', fromUserId: ISSUER, toUserId: RECIPIENT, status: InvoiceStatus.SENT };

  it('lets both parties read it', async () => {
    const { service } = makeService({ invoice });
    await expect(service.findById('inv-1', ISSUER)).resolves.toBeDefined();
    await expect(service.findById('inv-1', RECIPIENT)).resolves.toBeDefined();
  });

  it('refuses anyone else', async () => {
    const { service } = makeService({ invoice });
    await expect(service.findById('inv-1', STRANGER)).rejects.toThrow(ForbiddenException);
  });
});

describe('updateStatus', () => {
  const sent = { id: 'inv-1', fromUserId: ISSUER, toUserId: RECIPIENT, status: InvoiceStatus.SENT };

  it('lets only the recipient mark it paid', async () => {
    // The issuer marking their own invoice paid would be marking their own homework.
    const { service } = makeService({ invoice: sent });
    await expect(service.updateStatus('inv-1', ISSUER, InvoiceStatus.PAID)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.updateStatus('inv-1', RECIPIENT, InvoiceStatus.PAID)).resolves.toBeDefined();
  });

  it('lets only the issuer send or cancel', async () => {
    const { service } = makeService({ invoice: { ...sent, status: InvoiceStatus.DRAFT } });
    await expect(service.updateStatus('inv-1', RECIPIENT, InvoiceStatus.CANCELLED)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('refuses to change an invoice that is already paid', async () => {
    const { service } = makeService({ invoice: { ...sent, status: InvoiceStatus.PAID } });
    await expect(service.updateStatus('inv-1', RECIPIENT, InvoiceStatus.CANCELLED)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses a stranger entirely', async () => {
    const { service } = makeService({ invoice: sent });
    await expect(service.updateStatus('inv-1', STRANGER, InvoiceStatus.PAID)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('stamps paidAt when it is paid', async () => {
    const { service, prisma } = makeService({ invoice: sent });
    await service.updateStatus('inv-1', RECIPIENT, InvoiceStatus.PAID);
    expect(prisma.invoice.update.mock.calls[0][0].data.paidAt).toBeInstanceOf(Date);
  });
});

describe('units', () => {
  it('refuses a rate in rupees, which would bill a hundredth of what was meant', async () => {
    const { service } = makeService();
    // ₹250.50 sent as rupees instead of 25050 paise. Silently accepting it
    // and rounding to 251 paise is how an invoice ends up asking for ₹2.51.
    await expect(
      service.create(ISSUER, { toUserId: RECIPIENT, lineItems: [{ description: 'Reel', qty: 1, rate: 250.5 }] }),
    ).rejects.toThrow('paise');
  });

  it('refuses a fractional quantity', async () => {
    const { service } = makeService();
    await expect(
      service.create(ISSUER, { toUserId: RECIPIENT, lineItems: [{ description: 'Reel', qty: 1.5, rate: 25000 }] }),
    ).rejects.toThrow('whole number');
  });

  it('keeps large invoices exact, where a Float would not', async () => {
    const { service } = makeService();
    // ₹1 crore in paise. Well inside BigInt, and the kind of figure where
    // floating point starts costing paise.
    const inv = await service.create(ISSUER, {
      toUserId: RECIPIENT,
      lineItems: [{ description: 'Annual retainer', qty: 12, rate: 1_00_00_00_000 }],
    });
    expect(inv.subtotal).toBe(1_200_00_00_000n);
    expect(inv.taxAmount).toBe(216_00_00_000n);
    expect(inv.total).toBe(1_416_00_00_000n);
    // The invariant that matters: the parts add up to the whole, exactly.
    expect(inv.subtotal - 0n + inv.taxAmount).toBe(inv.total);
  });
});

/**
 * A campaign id is not a field the caller gets to choose freely.
 *
 * `campaignId` came straight off the body and was stored unchecked, so anyone
 * authenticated could hang an invoice off any brand's campaign — it then shows
 * up in that campaign's records and exports, attributed to a deal its owner
 * never made. No money moves, which is exactly why it went unnoticed: it is an
 * integrity hole in the records the money is reconciled against.
 */
describe('attaching an invoice to a campaign', () => {
  const ISSUER = 'issuer-1';
  const withCampaign = { toUserId: RECIPIENT, campaignId: 'camp-1', lineItems: items };

  it("refuses a campaign the issuer has nothing to do with", async () => {
    const { service } = makeService({ campaign: { brandId: 'some-other-brand' } });
    await expect(service.create(ISSUER, withCampaign)).rejects.toThrow('Campaign not found');
  });

  it('refuses a campaign id that does not exist', async () => {
    // 404 rather than 403 — a stranger should not learn the id is real.
    const { service } = makeService({ campaign: null });
    await expect(service.create(ISSUER, withCampaign)).rejects.toThrow('Campaign not found');
  });

  it('allows the brand who owns the campaign', async () => {
    const { service } = makeService({ campaign: { brandId: ISSUER } });
    await expect(service.create(ISSUER, withCampaign)).resolves.toBeDefined();
  });

  it('allows a creator who was accepted onto it', async () => {
    // The usual direction: a creator billing the brand they worked for.
    const { service } = makeService({
      campaign: { brandId: 'some-brand' },
      application: { id: 'app-1' },
    });
    await expect(service.create(ISSUER, withCampaign)).resolves.toBeDefined();
  });

  it('leaves an invoice with no campaign alone', async () => {
    const { service, prisma } = makeService();
    await expect(service.create(ISSUER, { toUserId: RECIPIENT, lineItems: items })).resolves.toBeDefined();
    expect(prisma.campaign.findUnique).not.toHaveBeenCalled();
  });
});

/**
 * PAID is a bookkeeping note, and it must not contradict the ledger.
 *
 * Marking an invoice paid moves no money — no posting, no release. For work
 * done off Instilify that is the point. For an invoice attached to a campaign
 * it is a lie waiting to happen, because money on a campaign moves through
 * escrow: a PAID invoice beside an unreleased escrow says the creator has been
 * paid when the ledger says they have not.
 */
describe('marking an invoice paid', () => {
  const RECIPIENT_USER = RECIPIENT;

  it('refuses on an invoice attached to a campaign', async () => {
    const { service } = makeService({
      invoice: { id: 'inv-1', fromUserId: 'issuer-1', toUserId: RECIPIENT_USER, status: 'SENT', campaignId: 'camp-1' },
    });
    await expect(
      service.updateStatus('inv-1', RECIPIENT_USER, 'PAID' as never),
    ).rejects.toThrow(/releasing the escrow/i);
  });

  it('allows it on an off-platform invoice, which is what the status is for', async () => {
    const { service } = makeService({
      invoice: { id: 'inv-1', fromUserId: 'issuer-1', toUserId: RECIPIENT_USER, status: 'SENT', campaignId: null },
    });
    await expect(service.updateStatus('inv-1', RECIPIENT_USER, 'PAID' as never)).resolves.toBeDefined();
  });

  it('still only lets the recipient do it', async () => {
    const { service } = makeService({
      invoice: { id: 'inv-1', fromUserId: 'issuer-1', toUserId: RECIPIENT_USER, status: 'SENT', campaignId: null },
    });
    await expect(
      service.updateStatus('inv-1', 'issuer-1', 'PAID' as never),
    ).rejects.toThrow(/only the recipient/i);
  });
});
