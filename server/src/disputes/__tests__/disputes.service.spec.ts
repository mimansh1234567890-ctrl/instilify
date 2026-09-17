import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DisputeStatus, EscrowStatus, LedgerDirection, UserRole } from '@prisma/client';

import { DisputesService } from '../disputes.service';

/**
 * A dispute is the one place where someone who is not a party decides where
 * money goes, so what matters is: who may decide, that the award disposes of
 * exactly what is held, and that deciding twice cannot pay twice.
 */

const BRAND = { id: 'brand-1', role: UserRole.BRAND };
const CREATOR = { id: 'creator-1', role: UserRole.CREATOR };
const STRANGER = { id: 'stranger-1', role: UserRole.CREATOR };
const STAFF = { id: 'admin-1', role: UserRole.ADMIN };

const escrow = {
  id: 'esc-1',
  campaignId: 'camp-1',
  brandId: BRAND.id,
  creatorId: CREATOR.id,
  amount: 5000000n,
  creatorAmount: 4500000n,
  releasedAmount: 0n,
  // An unregistered platform: no TAN, so nothing is withheld and every case
  // written before the tax spine still describes this escrow exactly.
  tdsAmount: 0n,
  tdsBps: 0,
  currency: 'INR',
  paymentIntentId: 'pi_123' as string | null,
  status: EscrowStatus.FUNDED as EscrowStatus,
};

const dispute = {
  id: 'dsp-1',
  escrowId: escrow.id,
  campaignId: 'camp-1',
  filedBy: CREATOR.id,
  against: BRAND.id,
  status: DisputeStatus.UNDER_REVIEW as DisputeStatus,
};

function makeService(over: {
  dispute?: Partial<typeof dispute> | null;
  escrow?: Partial<typeof escrow> & { releasedAmount?: bigint };
  /** Debits already posted against the escrow, i.e. released earlier. */
  released?: bigint;
  /** What the shared refund service does when asked. */
  refundThrows?: unknown;
} = {}) {
  const escrowRow = { ...escrow, ...over.escrow };
  const disputeRow = over.dispute === null ? null : { ...dispute, ...over.dispute, escrow: escrowRow };

  const audit = {
    record: jest.fn().mockResolvedValue(undefined),
    recordIn: jest.fn().mockResolvedValue(undefined),
    history: jest.fn().mockResolvedValue([]),
  };
  const tx = {
    dispute: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'dsp-new', ...data })),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...disputeRow, ...data })),
      /*
       * `resolve` claims the dispute rather than writing over it, so two staff
       * resolving at once cannot both credit the wallet. The double honours
       * `where.status` for the same reason the offers double honours its own:
       * a stub that always answers `{ count: 1 }` would let the assertion pass
       * whatever the guard said.
       */
      updateMany: jest.fn().mockImplementation(({ where, data }) => {
        if (!disputeRow) return Promise.resolve({ count: 0 });
        if (where?.status !== undefined && where.status !== disputeRow.status) {
          return Promise.resolve({ count: 0 });
        }
        Object.assign(disputeRow, data);
        return Promise.resolve({ count: 1 });
      }),
      findUniqueOrThrow: jest.fn().mockImplementation(() => Promise.resolve({ ...disputeRow })),
    },
    escrow: {
      update: jest.fn().mockResolvedValue(escrowRow),
      // Withdrawing now reads releasedAmount back, so it can restore
      // PARTIAL_RELEASE rather than always claiming the full hold.
      findUnique: jest.fn().mockResolvedValue(escrowRow),
    },
    wallet: {
      upsert: jest.fn().mockResolvedValue({ id: 'w-1' }),
      // The award has to move the cache with the ledger, or the two books
      // disagree by exactly the awarded amount from that moment on.
      update: jest.fn().mockResolvedValue({}),
    },
    transaction: { create: jest.fn().mockResolvedValue({}) },
    auditLog: { create: jest.fn() },
    // A registered platform writes the deduction beside the liability that
    // creates it; an unregistered one reaches neither.
    tdsRecord: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const prisma = {
    dispute: {
      findUnique: jest.fn().mockResolvedValue(disputeRow),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    escrow: { findUnique: jest.fn().mockResolvedValue(escrowRow) },
    taxProfile: { findUnique: jest.fn().mockResolvedValue({ panLast4: '1234' }) },
    ledgerEntry: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: over.released ?? 0n } }),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };
  const ledger = {
    /*
     * What is still held, which `DisputesService` now asks the ledger for
     * rather than computing from `escrow.amount` minus escrow-keyed debits.
     * The old copy could not see refund postings at all.
     */
    heldAgainstEscrow: jest.fn().mockResolvedValue(
      (escrowRow.amount as bigint) - ((over.released as bigint | undefined) ?? 0n),
    ),
    accountFor: jest.fn().mockImplementation((ref) => Promise.resolve(`acct-${ref.type}`)),
    post: jest.fn().mockResolvedValue({}),
  };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined), counterpartyOf: jest.fn() };
  const payments = { refund: jest.fn().mockResolvedValue({ providerRef: 're_1' }) };

  /**
   * The shared refund service both this path and cancellation now go through.
   *
   * The dispute path used to call the provider directly and write nothing down,
   * which is what left a dispute refund with no `Refund` row for its own
   * settlement webhook to find.
   */
  const refunds = {
    request: (over as any).refundThrows
      ? jest.fn().mockRejectedValue((over as any).refundThrows)
      : jest.fn().mockResolvedValue({ id: 'ref-1', status: 'PROCESSING' }),
    safeToUndo: jest.fn().mockResolvedValue(true),
  };
  const service = new DisputesService(
      prisma as never, ledger as never, audit as never, refunds as never,
      notifier as never,
    );
  return { service, prisma, tx, audit, ledger, payments, refunds, notifier };
}

const award = { amountBrand: 0, amountCreator: 5000000, resolution: 'Deliverables were met.' };

describe('file', () => {
  it('holds the escrow shut in the same transaction as the filing', async () => {
    const { service, tx } = makeService();
    await service.file(CREATOR.id, { escrowId: escrow.id, reason: 'Brand will not release' });
    expect(tx.escrow.update.mock.calls[0][0].data.status).toBe(EscrowStatus.DISPUTED);
  });

  it('files against the other party, not whoever the caller names', async () => {
    const { service, tx } = makeService();
    await service.file(CREATOR.id, { escrowId: escrow.id, reason: 'x', against: 'someone-else' } as never);
    expect(tx.dispute.create.mock.calls[0][0].data.against).toBe(BRAND.id);
  });

  it('tells a non-party the escrow does not exist', async () => {
    const { service } = makeService();
    await expect(
      service.file(STRANGER.id, { escrowId: escrow.id, reason: 'x' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('refuses a second open dispute on the same escrow', async () => {
    const { service, prisma } = makeService();
    prisma.dispute.findFirst.mockResolvedValue({ id: 'dsp-existing' });
    await expect(
      service.file(CREATOR.id, { escrowId: escrow.id, reason: 'x' }),
    ).rejects.toThrow('already has an open dispute');
  });

  it('refuses to dispute an escrow that is already settled', async () => {
    const { service } = makeService({ escrow: { status: EscrowStatus.RELEASED } });
    await expect(
      service.file(CREATOR.id, { escrowId: escrow.id, reason: 'x' }),
    ).rejects.toThrow('nothing held to dispute');
  });
});

describe('resolve', () => {
  it('refuses anyone who is not staff', async () => {
    const { service } = makeService();
    await expect(service.resolve('dsp-1', BRAND, award)).rejects.toThrow(ForbiddenException);
    await expect(service.resolve('dsp-1', CREATOR, award)).rejects.toThrow(ForbiddenException);
  });

  it('requires the award to add up to exactly what is held', async () => {
    const { service } = makeService();
    await expect(
      service.resolve('dsp-1', STAFF, { ...award, amountCreator: 4000000 }),
    ).rejects.toThrow('must add up');
    await expect(
      service.resolve('dsp-1', STAFF, { amountBrand: 3000000, amountCreator: 3000000, resolution: 'x' }),
    ).rejects.toThrow('must add up');
  });

  it('measures what is held from the ledger, not the escrow row', async () => {
    // Two million was already released, so only three is left to award — even
    // though the escrow row still says the full amount was funded.
    const { service } = makeService({ released: 2000000n });
    await expect(service.resolve('dsp-1', STAFF, award)).rejects.toThrow('must add up');
    await expect(
      service.resolve('dsp-1', STAFF, { ...award, amountCreator: 3000000 }),
    ).resolves.toBeTruthy();
  });

  it('keys the posting on the dispute so a retry cannot pay twice', async () => {
    const { service, ledger } = makeService();
    await service.resolve('dsp-1', STAFF, award);
    expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('dispute-award:dsp-1');
  });

  it('credits the creator internally and refunds the brand through the provider', async () => {
    const { service, ledger, refunds } = makeService();
    await service.resolve('dsp-1', STAFF, {
      amountBrand: 2000000,
      amountCreator: 3000000,
      resolution: 'Split.',
    });
    // Only the creator's share moves in the ledger now. The brand's share stays
    // in escrow until the refund webhook says the cash actually left.
    const legs = ledger.post.mock.calls[0][0].legs;
    expect(legs).toHaveLength(2);
    expect(legs.find((l: never) => (l as { direction: string }).direction === LedgerDirection.DEBIT).amount).toBe(3000000n);
    expect(refunds.request).toHaveBeenCalledWith(
      expect.objectContaining({ providerRef: 'pi_123', amount: 2000000n, currency: 'INR' }),
    );
  });

  it('moves nothing internally when the refund fails', async () => {
    // Found live: the ledger leg posted first, then the provider threw because
    // no Stripe key was set. The creator had been paid, the brand had not been
    // refunded, and the dispute was still UNDER_REVIEW.
    const { service, ledger, refunds, tx } = makeService();
    refunds.request.mockRejectedValue(new Error('stripe is not configured on this server'));
    await expect(
      service.resolve('dsp-1', STAFF, { amountBrand: 2000000, amountCreator: 3000000, resolution: 'Split.' }),
    ).rejects.toThrow('not configured');
    expect(ledger.post).not.toHaveBeenCalled();
    expect(tx.dispute.update).not.toHaveBeenCalled();
  });

  it('posts nothing when the whole award goes to the brand', async () => {
    const { service, ledger, refunds } = makeService();
    await service.resolve('dsp-1', STAFF, { amountBrand: 5000000, amountCreator: 0, resolution: 'Not delivered.' });
    expect(ledger.post).not.toHaveBeenCalled();
    expect(refunds.request).toHaveBeenCalled();
  });

  it('refuses a brand award when there is no charge to refund against', async () => {
    const { service, ledger, refunds } = makeService({
      escrow: { paymentIntentId: null },
      refundThrows: new Error('This escrow has no recorded payment to refund against'),
    });
    await expect(
      service.resolve('dsp-1', STAFF, { amountBrand: 5000000, amountCreator: 0, resolution: 'x' }),
    ).rejects.toThrow('no recorded payment to refund against');
    // And nothing partial happened on the way to refusing.
    expect(ledger.post).not.toHaveBeenCalled();
    expect(refunds.request).not.toHaveBeenCalled();
  });

  it('refuses to resolve a dispute that is not open for a decision', async () => {
    const { service } = makeService({ dispute: { status: DisputeStatus.CLOSED } });
    await expect(service.resolve('dsp-1', STAFF, award)).rejects.toThrow('cannot become');
  });

  it('requires the decision to be written down', async () => {
    const { service } = makeService();
    await expect(service.resolve('dsp-1', STAFF, { ...award, resolution: '  ' })).rejects.toThrow('what was decided');
  });

  it('records who resolved it', async () => {
    const { service, tx } = makeService();
    await service.resolve('dsp-1', STAFF, award);
    const claim = tx.dispute.updateMany.mock.calls[0][0];
    expect(claim.data.resolvedBy).toBe(STAFF.id);
    // And the claim is conditional, which is what stops a second staff member
    // resolving the same dispute and crediting the wallet twice.
    expect(claim.where).toMatchObject({ id: 'dsp-1', status: expect.anything() });
  });

  /*
   * Filing a dispute told the other party, because their money had just
   * frozen. Resolving it — when that money is actually divided and the escrow
   * closes — told nobody at all. It was audited and left there, so both the
   * person who raised it and the person whose money it was found out only by
   * going to look.
   */
  it('tells both sides, each of them their own share', async () => {
    const { service, notifier } = makeService();
    await service.resolve('dsp-1', STAFF, award);

    const sent = notifier.notify.mock.calls.map((c: any[]) => c[0]);
    expect(sent.map((n: any) => n.userId).sort()).toEqual([BRAND.id, CREATOR.id].sort());

    // The award here sends the whole held amount to the creator and nothing
    // back to the brand — and each side is told its own number.
    const toCreator = sent.find((n: any) => n.userId === CREATOR.id);
    const toBrand = sent.find((n: any) => n.userId === BRAND.id);
    expect(toCreator.body).toContain('₹50,000');
    expect(toCreator.body).toContain('goes to you');
    expect(toBrand.body).toContain('comes back to you');
    expect(toBrand.body).not.toContain('₹50,000');
  });

  it('tells nobody when the resolution is refused', async () => {
    // Sent after the transaction on purpose: a notice about a split that
    // never happened is worse than no notice.
    const { service, notifier } = makeService();
    await expect(
      service.resolve('dsp-1', STAFF, { ...award, resolution: '   ' }),
    ).rejects.toThrow();

    expect(notifier.notify).not.toHaveBeenCalled();
  });
});

describe('transition', () => {
  it('will not let a status change stand in for an award', async () => {
    const { service } = makeService();
    await expect(
      service.transition('dsp-1', STAFF, DisputeStatus.RESOLVED_CREATOR),
    ).rejects.toThrow('instead of setting its status');
  });

  it('lets the filer withdraw, and gives the escrow back', async () => {
    const { service, tx } = makeService({ dispute: { status: DisputeStatus.OPEN } });
    await service.transition('dsp-1', CREATOR, DisputeStatus.CLOSED);
    expect(tx.escrow.update.mock.calls[0][0].data.status).toBe(EscrowStatus.FUNDED);
  });

  it('restores PARTIAL_RELEASE, not FUNDED, when some had already been paid', async () => {
    // Always writing FUNDED claimed the whole creator amount was still held
    // while releasedAmount said otherwise — a combination that reads as
    // "nothing released yet" to anything checking status.
    const { service, tx } = makeService({
      dispute: { status: DisputeStatus.OPEN },
      escrow: { releasedAmount: 5_000n },
    });
    await service.transition('dsp-1', CREATOR, DisputeStatus.CLOSED);
    expect(tx.escrow.update.mock.calls[0][0].data.status).toBe(EscrowStatus.PARTIAL_RELEASE);
  });

  it('refuses a dispute on an escrow that has not been paid for', async () => {
    // Filing set it to DISPUTED, and the funding webhook claims only rows still
    // in PENDING_PAYMENT — so the brand's money arrived and the escrow could
    // never become FUNDED or be released.
    const { service } = makeService({ escrow: { status: EscrowStatus.PENDING_PAYMENT } });
    await expect(
      service.file(CREATOR.id, { escrowId: escrow.id, reason: 'x' }),
    ).rejects.toThrow('not been paid yet');
  });

  it('does not let the other party withdraw a dispute filed against them', async () => {
    const { service } = makeService({ dispute: { status: DisputeStatus.OPEN } });
    await expect(
      service.transition('dsp-1', BRAND, DisputeStatus.CLOSED),
    ).rejects.toThrow(ForbiddenException);
  });

  it('keeps review and escalation to staff', async () => {
    const { service } = makeService({ dispute: { status: DisputeStatus.OPEN } });
    await expect(
      service.transition('dsp-1', CREATOR, DisputeStatus.UNDER_REVIEW),
    ).rejects.toThrow('Only staff');
  });

  it('will not send an escalated dispute back for another review', async () => {
    const { service } = makeService({ dispute: { status: DisputeStatus.ESCALATED } });
    await expect(
      service.transition('dsp-1', STAFF, DisputeStatus.UNDER_REVIEW),
    ).rejects.toThrow('cannot become');
  });
});

describe('visibility', () => {
  it('tells a non-party the dispute does not exist', async () => {
    const { service } = makeService();
    await expect(service.findById('dsp-1', STRANGER)).rejects.toThrow(NotFoundException);
  });

  it('lets both parties and staff read it', async () => {
    const { service } = makeService();
    await expect(service.findById('dsp-1', CREATOR)).resolves.toBeTruthy();
    await expect(service.findById('dsp-1', BRAND)).resolves.toBeTruthy();
    await expect(service.findById('dsp-1', STAFF)).resolves.toBeTruthy();
  });

  it('scopes the list for a party but not for staff', async () => {
    const { service, prisma } = makeService();
    await service.findAll(CREATOR);
    expect(prisma.dispute.findMany.mock.calls[0][0].where.OR).toEqual([
      { filedBy: CREATOR.id }, { against: CREATOR.id },
    ]);
    await service.findAll(STAFF);
    expect(prisma.dispute.findMany.mock.calls[1][0].where.OR).toBeUndefined();
  });
});

/**
 * An award has to move both books.
 *
 * The ledger was credited and `wallet.balance` was not, so the two disagreed
 * by exactly the awarded amount from that moment on. No money was lost —
 * payouts check the ledger — but `getBalance` reads the column, so the app
 * showed the creator less than they had.
 */
describe('a dispute award keeps the wallet cache in step', () => {
  it('increments the balance by what was awarded', async () => {
    const { service, tx } = makeService();
    await service.resolve('dsp-1', STAFF, award);
    expect(tx.wallet.update.mock.calls[0][0].data.balance).toEqual({ increment: 5_000_000n });
  });

  it('counts it towards lifetime earnings, like a release does', async () => {
    const { service, tx } = makeService();
    await service.resolve('dsp-1', STAFF, award);
    expect(tx.wallet.update.mock.calls[0][0].data.totalEarned).toEqual({ increment: 5_000_000n });
  });

  it('leaves the cache alone when the whole award goes back to the brand', async () => {
    const { service, tx } = makeService();
    await service.resolve('dsp-1', STAFF, {
      amountBrand: 5000000,
      amountCreator: 0,
      resolution: 'Work was not delivered.',
    });
    expect(tx.wallet.update).not.toHaveBeenCalled();
  });
});

/**
 * ── What a dispute may not give away ───────────────────────────────────
 *
 * A dispute award disposes of the whole remaining hold, and that rule is why a
 * disputed deal earns Instilify nothing: the fee is inside the hold and goes
 * with everything else. The s.194-O deduction was never the platform's to
 * waive — it came out of the creator's own money at funding and is owed to the
 * department against their PAN — but it went out with the award anyway, with
 * no `TdsRecord` behind it and `escrow.tdsAmount` still claiming a deduction
 * that had not happened.
 *
 * The arithmetic lives in `dispute-math.spec.ts`. These cases pin the
 * postings, because the defect was that one of them did not exist.
 */
describe('resolving a dispute on a registered platform', () => {
  // ₹50,000 held on a ₹1,00,000 deal withheld at 0.1%.
  const taxedEscrow = { tdsAmount: 10_000n, tdsBps: 10, creatorAmount: 4_500_000n };

  const byKey = (ledger: { post: jest.Mock }) =>
    Object.fromEntries(
      ledger.post.mock.calls.map((c: unknown[]) => {
        const p = c[0] as { idempotencyKey: string; legs: { amount: bigint; accountId: string }[] };
        return [p.idempotencyKey, { amount: p.legs[1].amount, to: p.legs[1].accountId }];
      }),
    );

  it('pays the creator net and posts the deduction as its own liability', async () => {
    const { service, ledger } = makeService({ escrow: taxedEscrow });
    await service.resolve('dsp-1', STAFF, award); // ₹50,000 to the creator

    expect(byKey(ledger)).toEqual({
      'dispute-award:dsp-1': { amount: 4_995_000n, to: 'acct-USER_AVAILABLE' },
      'dispute-tds:dsp-1': { amount: 5_000n, to: 'acct-TDS_PAYABLE' },
    });
  });

  it('still empties the hold exactly, so nothing is stranded', async () => {
    const { service, ledger } = makeService({ escrow: taxedEscrow });
    await service.resolve('dsp-1', STAFF, award);
    const out = ledger.post.mock.calls.reduce(
      (sum: bigint, c: unknown[]) => sum + (c[0] as { legs: { amount: bigint }[] }).legs[0].amount,
      0n,
    );
    expect(out).toBe(5_000_000n);
  });

  it('moves the wallet cache by what the ledger credited, not by the gross', async () => {
    /**
     * Incrementing by the award would put the cache ahead of the ledger by
     * exactly the deduction, and `getBalance` would report drift on every read
     * from then on — showing the creator money no payout could find.
     */
    const { service, tx } = makeService({ escrow: taxedEscrow });
    await service.resolve('dsp-1', STAFF, award);
    expect(tx.wallet.update.mock.calls[0][0].data.balance.increment).toBe(4_995_000n);
  });

  it('writes the deduction the creator has to be able to claim', async () => {
    const { service, tx } = makeService({ escrow: taxedEscrow });
    await service.resolve('dsp-1', STAFF, award);
    const [row] = tx.tdsRecord.createMany.mock.calls[0][0].data;
    expect(row).toMatchObject({
      deducteeId: CREATOR.id,
      escrowId: 'esc-1',
      panLast4: '1234',
      rateBps: 10,
      tdsAmount: 5_000n,
    });
  });

  it('tells the creator what was deducted rather than a figure they will not see', async () => {
    const { service, notifier } = makeService({ escrow: taxedEscrow });
    await service.resolve('dsp-1', STAFF, award);
    const body = notifier.notify.mock.calls.find(
      (c: unknown[]) => (c[0] as { userId: string }).userId === CREATOR.id,
    )[0].body;
    expect(body).toContain('TDS');
    expect(body).toContain('₹49,950');
  });

  it('deducts nothing when the whole hold goes back to the brand', async () => {
    // Nothing is credited to the creator, so there is nothing to deduct from
    // and no posting to make.
    const { service, ledger, tx } = makeService({ escrow: taxedEscrow });
    await service.resolve('dsp-1', STAFF, {
      amountBrand: 5000000,
      amountCreator: 0,
      resolution: 'Work was not delivered.',
    });
    expect(ledger.post).not.toHaveBeenCalled();
    expect(tx.tdsRecord.createMany).not.toHaveBeenCalled();
  });

  it('posts nothing tax-shaped when the platform is not registered', async () => {
    // The safety property: no TAN produces exactly the postings this path
    // produced before any of it existed.
    const { service, ledger, tx } = makeService();
    await service.resolve('dsp-1', STAFF, award);
    expect(Object.keys(byKey(ledger))).toEqual(['dispute-award:dsp-1']);
    expect(tx.tdsRecord.createMany).not.toHaveBeenCalled();
  });
});

/**
 * `dispute.filed` tells the other party their money just froze, precisely so
 * they do not find out by trying to release it. Nothing told them when it
 * thawed, so the same person went on believing the deal was stuck.
 */
describe('withdrawing a dispute', () => {
  it('tells the party it was filed against that the freeze is over', async () => {
    const { service, notifier } = makeService({ dispute: { status: DisputeStatus.OPEN } });
    await service.transition('dsp-1', CREATOR, DisputeStatus.CLOSED);

    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: BRAND.id, key: 'dispute.withdrawn:dsp-1' }),
    );
  });

  it('says nothing when staff merely close a resolved one', async () => {
    // Closing after a resolution is bookkeeping; resolve() has already told
    // both sides where the money went.
    const { service, notifier } = makeService({
      dispute: { status: DisputeStatus.RESOLVED_CREATOR },
    });
    await service.transition('dsp-1', STAFF, DisputeStatus.CLOSED);

    const withdrawn = notifier.notify.mock.calls.filter(
      (c: any[]) => String(c[0].key).startsWith('dispute.withdrawn'),
    );
    expect(withdrawn).toHaveLength(0);
  });
});

/**
 * Arriving second should read the same as being refused first.
 *
 * `file()` checks for an existing open dispute with a read outside the
 * transaction that creates the row, so two parties filing at once both passed
 * it — and either party may file on the same frozen deal, which makes it a
 * realistic shape rather than a double-tap. The money was never at risk:
 * `resolve()` requires the award to equal what the ledger says is held, so the
 * second one's resolution refuses. What it left was a dispute stuck OPEN in the
 * staff queue with no way through.
 *
 * `Dispute_one_open_per_escrow` refuses it now. This is the other half: the
 * refusal has to reach the caller as the sentence they would have got a
 * moment earlier, not as a 500.
 */
describe('two parties filing at the same moment', () => {
  const conflict = Object.assign(new Error('Unique constraint failed'), {
    code: 'P2002',
    meta: { target: 'Dispute_one_open_per_escrow' },
  });

  it('tells the one who lost exactly what the check tells the one who is late', async () => {
    const { service, prisma } = makeService();
    prisma.$transaction.mockRejectedValue(conflict);

    await expect(
      service.file(CREATOR.id, { escrowId: escrow.id, reason: 'Not delivered' }),
    ).rejects.toThrow('This escrow already has an open dispute');
  });

  it('does not swallow a failure that is not that one', async () => {
    // A constraint we did not anticipate must still surface, not be reported as
    // a duplicate dispute.
    const { service, prisma } = makeService();
    prisma.$transaction.mockRejectedValue(new Error('database went away'));

    await expect(
      service.file(CREATOR.id, { escrowId: escrow.id, reason: 'Not delivered' }),
    ).rejects.toThrow('database went away');
  });
});
