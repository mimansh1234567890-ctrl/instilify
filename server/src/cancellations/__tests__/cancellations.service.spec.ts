import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CancellationStatus, EscrowStatus, Prisma } from '@prisma/client';

import { CancellationsService } from '../cancellations.service';
import { RefundUnknownError } from '../../refunds/refunds.service';

/**
 * Ending a funded deal by agreement.
 *
 * Most of these assert restraint. A cancellation is the one place where a
 * single request can send money back to a brand, and the guards around it —
 * both parties, right states, conditional claim, provider before ledger — are
 * the substance of the feature.
 */

const BRAND = 'brand-1';
const CREATOR = 'creator-1';

const escrow = {
  id: 'esc-1',
  status: EscrowStatus.FUNDED,
  amount: 300_000n,
  creatorAmount: 285_000n,
  platformFee: 15_000n,
  // An unregistered platform: no TAN, no GSTIN, so both withholdings are zero
  // and this fixture is the pre-tax escrow every existing case was written
  // against. The taxed case has its own describe block below.
  gstOnFee: 0n,
  tdsAmount: 0n,
  tdsBps: 0,
  releasedAmount: 0n,
  currency: 'INR',
  brandId: BRAND,
  creatorId: CREATOR,
  campaignId: 'camp-1',
  paymentIntentId: 'order_1',
};

const proposal = {
  id: 'cx-1',
  escrowId: 'esc-1',
  initiatedById: BRAND,
  status: CancellationStatus.PROPOSED,
  proposedRelease: 0n,
  proposedRefund: 300_000n,
};

const duplicate = () =>
  new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });

function makeService(
  opts: {
    escrow?: unknown;
    proposal?: unknown;
    claimed?: number;
    refundThrows?: unknown;
    createThrows?: unknown;
    /** What state the durable refund row is left in, for the rollback check. */
    refundStatusAfter?: string;
    /** A failure in the internal step that runs *after* the provider call. */
    ledgerThrows?: unknown;
  } = {},
) {
  const prisma = {
    /**
     * The durable refund record, written before the provider is called.
     *
     * Its state is what decides whether a rollback is safe: only REQUESTED
     * (never asked) and FAILED (definitively refused) mean nothing left.
     */
    refund: {
      upsert: jest.fn().mockResolvedValue({ id: 'ref-1' }),
      update: jest.fn().mockResolvedValue({}),
      count: jest.fn().mockImplementation(({ where }: any) => {
        const after = opts.refundStatusAfter ?? 'REQUESTED';
        const wanted = where?.status?.in ?? [];
        return Promise.resolve(wanted.includes(after) ? 1 : 0);
      }),
    },
    escrow: {
      findUnique: jest.fn().mockResolvedValue(opts.escrow === undefined ? escrow : opts.escrow),
      updateMany: jest.fn().mockResolvedValue({ count: opts.claimed ?? 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    dealCancellation: {
      findUnique: jest.fn().mockResolvedValue(opts.proposal === undefined ? proposal : opts.proposal),
      findMany: jest.fn().mockResolvedValue([]),
      create: opts.createThrows
        ? jest.fn().mockRejectedValue(opts.createThrows)
        : jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'cx-new', ...data })),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'cx-1', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    // A registered platform writes the deduction beside the liability, so the
    // mock has to answer both. An unregistered one never reaches either.
    taxProfile: {
      findUnique: jest.fn().mockResolvedValue({ panLast4: '1234' }),
    },
    tdsRecord: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(prisma)),
  };
  const ledger = {
    accountFor: jest.fn().mockImplementation(({ type }) => Promise.resolve(`acct-${type}`)),
    post: opts.ledgerThrows
      ? jest.fn().mockRejectedValue(opts.ledgerThrows)
      : jest.fn().mockResolvedValue({ id: 'post-1' }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined), recordIn: jest.fn().mockResolvedValue(undefined) };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined) };
  /**
   * The shared refund service, which both cancellation and dispute resolution
   * now go through. It owns the durable row and the provider call; the caller
   * only decides whether it may put its own state back, which it asks with
   * `safeToUndo`.
   */
  const refunds = {
    request: opts.refundThrows
      ? jest.fn().mockRejectedValue(opts.refundThrows)
      : jest.fn().mockResolvedValue({ id: 'ref-1', status: 'PROCESSING' }),
    safeToUndo: jest.fn().mockImplementation(() => {
      const after = opts.refundStatusAfter ?? 'REQUESTED';
      return Promise.resolve(after === 'REQUESTED' || after === 'FAILED');
    }),
  };
  const payments = {
    refund: opts.refundThrows
      ? jest.fn().mockRejectedValue(opts.refundThrows)
      : jest.fn().mockResolvedValue({ providerRef: 'ref_1' }),
  };
  return {
    service: new CancellationsService(
      prisma as never,
      ledger as never,
      audit as never,
      notifier as never,
      refunds as never,
    ),
    prisma,
    ledger,
    refunds,
    payments,
    audit,
    notifier,
  };
}

describe('proposing', () => {
  const input = { reason: 'The campaign was shelved.' };

  it('lets the brand propose', async () => {
    const { service, prisma } = makeService();
    await service.propose('esc-1', BRAND, input);
    expect(prisma.dealCancellation.create.mock.calls[0][0].data.initiatedById).toBe(BRAND);
  });

  it('lets the creator propose', async () => {
    const { service, prisma } = makeService();
    await service.propose('esc-1', CREATOR, input);
    expect(prisma.dealCancellation.create.mock.calls[0][0].data.initiatedById).toBe(CREATOR);
  });

  it('hides the deal from anyone else', async () => {
    const { service } = makeService();
    await expect(service.propose('esc-1', 'stranger', input)).rejects.toThrow(NotFoundException);
  });

  it('MOVES NO MONEY', async () => {
    // A proposal is a sentence, not a transaction.
    const { service, ledger, payments, prisma } = makeService();
    await service.propose('esc-1', BRAND, input);
    expect(ledger.post).not.toHaveBeenCalled();
    expect(payments.refund).not.toHaveBeenCalled();
    expect(prisma.escrow.updateMany).not.toHaveBeenCalled();
  });

  it('computes the split rather than accepting it', async () => {
    const { service, prisma } = makeService();
    await service.propose('esc-1', BRAND, input);
    const data = prisma.dealCancellation.create.mock.calls[0][0].data;
    expect(data.proposedRefund).toBe(300_000n);
    expect(data.proposedRelease).toBe(0n);
  });

  it('refuses a figure that disagrees with the facts', async () => {
    // A client that has drifted should be told, not silently corrected.
    const { service } = makeService();
    await expect(
      service.propose('esc-1', BRAND, { ...input, proposedRefund: 999_999 }),
    ).rejects.toThrow(/refundable balance/i);
  });

  it('sends a deal in dispute to the dispute path', async () => {
    const { service } = makeService({ escrow: { ...escrow, status: EscrowStatus.DISPUTED } });
    await expect(service.propose('esc-1', BRAND, input)).rejects.toThrow(/staff decide/i);
  });

  it('refuses an escrow that was never paid for', async () => {
    const { service } = makeService({ escrow: { ...escrow, status: EscrowStatus.PENDING_PAYMENT } });
    await expect(service.propose('esc-1', BRAND, input)).rejects.toThrow(/nothing to unwind/i);
  });

  it('refuses a settled deal', async () => {
    const { service } = makeService({ escrow: { ...escrow, status: EscrowStatus.RELEASED } });
    await expect(service.propose('esc-1', BRAND, input)).rejects.toThrow(/already settled/i);
  });

  it('refuses a cancelled deal a second time', async () => {
    const { service } = makeService({ escrow: { ...escrow, status: EscrowStatus.CANCELLED } });
    await expect(service.propose('esc-1', BRAND, input)).rejects.toThrow(/already settled/i);
  });

  it('requires a reason', async () => {
    const { service } = makeService();
    await expect(service.propose('esc-1', BRAND, { reason: '   ' })).rejects.toThrow(/say why/i);
  });

  it('allows only one open proposal at a time', async () => {
    const { service } = makeService({ createThrows: duplicate() });
    await expect(service.propose('esc-1', BRAND, input)).rejects.toThrow(/already an open cancellation/i);
  });
});

describe('accepting', () => {
  it('cannot be done by the party who proposed it', async () => {
    // One party wanting an outcome the other has not agreed to is a dispute.
    const { service } = makeService();
    await expect(service.accept('cx-1', BRAND)).rejects.toThrow(ForbiddenException);
  });

  it('claims the escrow before anything leaves the process', async () => {
    const { service, prisma } = makeService();
    await service.accept('cx-1', CREATOR);
    const claim = prisma.escrow.updateMany.mock.calls[0][0];
    expect(claim.data.status).toBe(EscrowStatus.CANCELLED);
    expect(claim.where.status.in).toEqual([EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE]);
  });

  it('PINS THE RELEASED AMOUNT THE REFUND WAS COMPUTED FROM', async () => {
    /*
     * The check against `proposedRefund` above catches a release that landed
     * before `loadEscrow`. It cannot catch one that lands after it.
     *
     * This claim pinned only the status, and `PARTIAL_RELEASE` is cancellable —
     * so a release committing in that window matched anyway, and the refund
     * that followed was for the whole escrow while the creator kept what had
     * just been released. `releaseEscrow` pinned the amount and not the status,
     * so each claim was blind to exactly what the other wrote and both won.
     */
    const { service, prisma } = makeService();
    await service.accept('cx-1', CREATOR);

    const claim = prisma.escrow.updateMany.mock.calls[0][0];
    expect(claim.where).toHaveProperty('releasedAmount');
  });

  it('refuses when another request got there first', async () => {
    // Two acceptances arriving together: only one changes a row.
    const { service, payments } = makeService({ claimed: 0 });
    await expect(service.accept('cx-1', CREATOR)).rejects.toThrow(/changed while/i);
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it('asks for the refund before touching the ledger', async () => {
    // The dispute path learned this: doing it the other way round ends with a
    // cancelled escrow, a fee taken, and a brand who was never refunded. The
    // provider call itself now lives in RefundsService, which records it first.
    const { service, refunds } = makeService();
    await service.accept('cx-1', CREATOR);
    expect(refunds.request.mock.calls[0][0]).toMatchObject({
      providerRef: 'order_1',
      idempotencyKey: 'deal-cancel:esc-1',
    });
  });

  it('does NOT post the brand refund itself', async () => {
    // `refund.succeeded` posts it when the provider confirms. Posting here too
    // would double-count the moment a real webhook arrived.
    const { service, ledger } = makeService();
    await service.accept('cx-1', CREATOR);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('puts the escrow back when the provider refuses', async () => {
    const { service, prisma } = makeService({ refundThrows: new Error('provider down') });
    await expect(service.accept('cx-1', CREATOR)).rejects.toThrow('provider down');
    const restore = prisma.escrow.updateMany.mock.calls[1][0];
    expect(restore.data.status).toBe(EscrowStatus.FUNDED);
  });

  it('refuses when there is no payment to refund against', async () => {
    // The check moved into RefundsService, which owns the provider reference.
    const { service, refunds } = makeService({
      escrow: { ...escrow, paymentIntentId: null },
      refundThrows: new BadRequestException('This escrow has no recorded payment to refund against'),
    });
    await expect(service.accept('cx-1', CREATOR)).rejects.toThrow(/no recorded payment/i);
    expect(refunds.request.mock.calls[0][0].providerRef).toBeNull();
  });

  it('refuses if the deal moved since it was proposed', async () => {
    // A release landing in between changes the arithmetic, and nobody should be
    // held to figures that have since moved.
    const { service } = makeService({ escrow: { ...escrow, releasedAmount: 100_000n } });
    await expect(service.accept('cx-1', CREATOR)).rejects.toThrow(/no longer match/i);
  });

  it('records what each party ended up with', async () => {
    const { service, audit } = makeService();
    await service.accept('cx-1', CREATOR);
    expect(audit.recordIn.mock.calls[0][1]).toMatchObject({
      action: 'cancellation.executed',
      metadata: expect.objectContaining({ refundToBrand: '300000' }),
    });
  });

  it('tells both parties', async () => {
    const { service, notifier } = makeService();
    await service.accept('cx-1', CREATOR);
    expect(notifier.notify.mock.calls.map((c: any[]) => c[0].userId).sort()).toEqual([BRAND, CREATOR].sort());
  });
});

describe('accepting a partly-released deal', () => {
  const partly = { ...escrow, status: EscrowStatus.PARTIAL_RELEASE, releasedAmount: 142_500n };
  const partProposal = { ...proposal, proposedRelease: 142_500n, proposedRefund: 150_000n };

  it('posts the fee the platform actually earned', async () => {
    const { service, ledger } = makeService({ escrow: partly, proposal: partProposal });
    await service.accept('cx-1', CREATOR);
    const posting = ledger.post.mock.calls[0][0];
    expect(posting.idempotencyKey).toBe('deal-cancel:esc-1');
    expect(posting.legs[0].amount).toBe(7_500n);
    expect(posting.legs[1].amount).toBe(7_500n);
  });

  it('refunds only the balance, never what the creator was paid', async () => {
    const { service, refunds } = makeService({ escrow: partly, proposal: partProposal });
    await service.accept('cx-1', CREATOR);
    expect(refunds.request.mock.calls[0][0].amount).toBe(150_000n);
  });
});

describe('accepting a fully-released deal', () => {
  const done = { ...escrow, status: EscrowStatus.PARTIAL_RELEASE, releasedAmount: 285_000n };
  const doneProposal = { ...proposal, proposedRelease: 285_000n, proposedRefund: 0n };

  it('asks for no refund, because there is nothing left', async () => {
    const { service, payments } = makeService({ escrow: done, proposal: doneProposal });
    await service.accept('cx-1', CREATOR);
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it('still earns the whole fee, and posts it once', async () => {
    const { service, ledger } = makeService({ escrow: done, proposal: doneProposal });
    await service.accept('cx-1', CREATOR);
    expect(ledger.post.mock.calls[0][0].legs[0].amount).toBe(15_000n);
  });
});

describe('rejecting and withdrawing', () => {
  it('lets the other party refuse, and moves nothing', async () => {
    const { service, ledger, payments, prisma } = makeService();
    await service.reject('cx-1', CREATOR);
    expect(prisma.dealCancellation.updateMany.mock.calls[0][0].data.status).toBe(
      CancellationStatus.DECLINED,
    );
    expect(ledger.post).not.toHaveBeenCalled();
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it('does not let the proposer reject their own proposal', async () => {
    const { service } = makeService();
    await expect(service.reject('cx-1', BRAND)).rejects.toThrow(/withdraw it/i);
  });

  it('lets the proposer withdraw', async () => {
    const { service, prisma } = makeService();
    await service.withdraw('cx-1', BRAND);
    expect(prisma.dealCancellation.updateMany.mock.calls[0][0].data.status).toBe(
      CancellationStatus.WITHDRAWN,
    );
  });

  it('does not let the other party withdraw it', async () => {
    const { service } = makeService();
    await expect(service.withdraw('cx-1', CREATOR)).rejects.toThrow(ForbiddenException);
  });

  it('refuses to answer a proposal twice', async () => {
    const { service } = makeService({ proposal: { ...proposal, status: CancellationStatus.DECLINED } });
    await expect(service.accept('cx-1', CREATOR)).rejects.toThrow(/already been answered/i);
  });
});

/**
 * The rollback that used to assume too much.
 *
 * `accept` claims the escrow CANCELLED, calls the provider, then posts the
 * platform's fee. When that last step failed, the catch put the escrow back to
 * FUNDED with a comment asserting "nothing moved" — while a refund the provider
 * had already accepted was on its way to the brand. The escrow read as funded,
 * the brand had their money, and the platform would have released to a creator
 * out of money it no longer held.
 *
 * The refund row is what makes the difference knowable: it is written before
 * the provider is called and never returns to REQUESTED afterwards.
 */
/**
 * What cancellation is responsible for, now that refunds are shared.
 *
 * The durable row, the provider call and the REQUESTED→PROCESSING→UNKNOWN
 * transitions all moved into `RefundsService` — one state machine for both
 * cancellation and dispute resolution, because the split between them was the
 * bug. What is left here is the decision only this caller can make: whether it
 * may put the escrow back.
 */
describe('a refund that may already have left', () => {
  const escrow = {
    id: 'esc-1',
    status: EscrowStatus.FUNDED,
    amount: 300_000n,
    creatorAmount: 285_000n,
    platformFee: 15_000n,
    gstOnFee: 0n,
    tdsAmount: 0n,
    tdsBps: 0,
    releasedAmount: 0n,
    currency: 'INR',
    brandId: BRAND,
    creatorId: CREATOR,
    campaignId: 'camp-1',
    paymentIntentId: 'order_1',
  };
  const proposal = {
    id: 'canc-1',
    escrowId: 'esc-1',
    proposedById: BRAND,
    status: CancellationStatus.PROPOSED,
    proposedRelease: 0n,
    proposedRefund: 300_000n,
    reason: 'Shelved.',
  };
  const partly = {
    escrow: { ...escrow, status: EscrowStatus.PARTIAL_RELEASE, releasedAmount: 142_500n },
    proposal: { ...proposal, proposedRelease: 142_500n, proposedRefund: 150_000n },
  };

  const rolledBack = (prisma: any) =>
    prisma.escrow.updateMany.mock.calls.some(
      (c: any[]) => c[0]?.data?.status === EscrowStatus.FUNDED || c[0]?.data?.status === EscrowStatus.PARTIAL_RELEASE,
    );

  it('asks the shared refund service rather than the provider directly', async () => {
    const { service, refunds, payments } = makeService({ escrow, proposal });
    await service.accept('canc-1', CREATOR);
    expect(refunds.request).toHaveBeenCalledWith(
      expect.objectContaining({
        escrowId: 'esc-1',
        amount: 300_000n,
        idempotencyKey: 'deal-cancel:esc-1',
        providerRef: 'order_1',
      }),
    );
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it('does NOT put the escrow back when the provider accepted and a later step failed', async () => {
    // The bug this whole change exists for, in one assertion. A partly-released
    // deal, so there is a fee to post *after* the provider call — the step that
    // used to fail and trigger the rollback.
    const { service, prisma } = makeService({
      ...partly,
      refundStatusAfter: 'PROCESSING',
      ledgerThrows: new Error('database went away'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow();
    expect(rolledBack(prisma)).toBe(false);
  });

  it('does NOT put the escrow back when the refund answer was ambiguous', async () => {
    const { service, prisma } = makeService({
      escrow,
      proposal,
      refundThrows: new RefundUnknownError('ref-1', 'no response within 20000ms'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow(/has not been lost/i);
    expect(rolledBack(prisma)).toBe(false);
  });

  it('DOES put the escrow back when the provider definitively refused', async () => {
    // Nothing left, so the two parties can fix whatever was wrong and try again.
    const { service, prisma } = makeService({
      escrow,
      proposal,
      refundThrows: new Error('order already fully refunded'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow(/already fully refunded/);
    expect(rolledBack(prisma)).toBe(true);
  });

  it('DOES put the escrow back when a later step fails and nothing was ever sent', async () => {
    const { service, prisma } = makeService({
      ...partly,
      refundStatusAfter: 'REQUESTED',
      ledgerThrows: new Error('database went away'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow();
    expect(rolledBack(prisma)).toBe(true);
  });

  it('asks the refund service whether undoing is safe, rather than assuming', async () => {
    const { service, refunds } = makeService({
      ...partly,
      refundStatusAfter: 'PROCESSING',
      ledgerThrows: new Error('database went away'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow();
    expect(refunds.safeToUndo).toHaveBeenCalledWith('ref-1');
  });
});

/**
 * ── The government's share of a cancelled deal ─────────────────────────
 *
 * `refundToBrand` was `amount − releasedAmount − feeEarned`, and once the
 * s.194-O and GST withholdings became part of `amount`, both were handed to
 * the brand: TDS already deducted from the creator was refunded to their
 * counterparty, and GST on commission the platform had earned went with it.
 * The ledger balanced throughout and every test passed.
 *
 * These cases pin the postings rather than the arithmetic — the arithmetic is
 * `cancellation-math.spec.ts` — because the defect was that two of them did
 * not exist.
 */
describe('accepting a partly-released deal on a registered platform', () => {
  // ₹1,00,000 at 5% fee, 18% GST on it, 0.1% TDS on the gross.
  const taxed = {
    ...escrow,
    status: EscrowStatus.PARTIAL_RELEASE,
    amount: 100_000_00n,
    platformFee: 500_000n,
    gstOnFee: 90_000n,
    tdsAmount: 10_000n,
    tdsBps: 10,
    creatorAmount: 9_400_000n,
    releasedAmount: 4_700_000n, // half
  };
  // ₹50,000 — not the ₹50,500 the old expression produced.
  const taxedProposal = { ...proposal, proposedRelease: 4_700_000n, proposedRefund: 5_000_000n };

  const postings = (ledger: any) =>
    Object.fromEntries(
      ledger.post.mock.calls.map((c: any[]) => [c[0].idempotencyKey, c[0].legs[1].amount]),
    );

  it('refunds the brand only its own money', async () => {
    const { service, refunds } = makeService({ escrow: taxed, proposal: taxedProposal });
    await service.accept('cx-1', CREATOR);
    expect(refunds.request.mock.calls[0][0].amount).toBe(5_000_000n);
  });

  it('posts the fee, the GST on it and the TDS as three separate liabilities', async () => {
    const { service, ledger } = makeService({ escrow: taxed, proposal: taxedProposal });
    await service.accept('cx-1', CREATOR);

    // Three amounts owed to three parties, reported on three different
    // returns. One combined "deductions" posting would have to be taken apart
    // again by anyone who needed either half of it.
    expect(postings(ledger)).toEqual({
      'deal-cancel:esc-1': 250_000n, //     ₹2,500 commission earned
      'deal-cancel-gst:esc-1': 45_000n, //  ₹450   GST on that commission
      'deal-cancel-tds:esc-1': 5_000n, //   ₹50    TDS on the credited gross
    });
  });

  it('credits each liability to the account that owes it', async () => {
    const { service, ledger } = makeService({ escrow: taxed, proposal: taxedProposal });
    await service.accept('cx-1', CREATOR);
    const byKey = Object.fromEntries(
      ledger.post.mock.calls.map((c: any[]) => [c[0].idempotencyKey, c[0].legs[1].accountId]),
    );
    // `accountFor` is mocked to echo the account type it was asked for.
    expect(byKey['deal-cancel-gst:esc-1']).toBe('acct-GST_PAYABLE');
    expect(byKey['deal-cancel-tds:esc-1']).toBe('acct-TDS_PAYABLE');
    expect(byKey['deal-cancel:esc-1']).toBe('acct-PLATFORM_FEE');
  });

  it('writes the deduction the creator has to be able to claim', async () => {
    /**
     * A liability with no `TdsRecord` behind it is a number nobody can file,
     * and money taken from a creator that they cannot see on their own
     * statement. The gross is the part of the deal actually credited, so the
     * rate on the record still explains its own amount.
     */
    const { service, prisma } = makeService({ escrow: taxed, proposal: taxedProposal });
    await service.accept('cx-1', CREATOR);

    const [row] = prisma.tdsRecord.createMany.mock.calls[0][0].data;
    expect(row).toMatchObject({
      deducteeId: CREATOR,
      escrowId: 'esc-1',
      panLast4: '1234',
      grossAmount: 5_000_000n, // half the ₹1,00,000 gross
      rateBps: 10,
      tdsAmount: 5_000n,
    });
    // Idempotent, like the posting beside it: a retry must not deduct twice.
    expect(prisma.tdsRecord.createMany.mock.calls[0][0].skipDuplicates).toBe(true);
  });

  it('posts nothing tax-shaped when the platform is not registered', async () => {
    // The safety property of the whole change: no TAN and no GSTIN produces
    // exactly the postings this path produced before any of it existed.
    const { service, ledger, prisma } = makeService({
      escrow: { ...taxed, gstOnFee: 0n, tdsAmount: 0n, tdsBps: 0, creatorAmount: 9_500_000n, releasedAmount: 4_750_000n },
      proposal: { ...proposal, proposedRelease: 4_750_000n, proposedRefund: 5_000_000n },
    });
    await service.accept('cx-1', CREATOR);

    expect(Object.keys(postings(ledger))).toEqual(['deal-cancel:esc-1']);
    expect(prisma.tdsRecord.createMany).not.toHaveBeenCalled();
  });
});

/**
 * Proposed, declined and executed all announce themselves. Taking a proposal
 * back did not — leaving the other party deciding on an offer that was gone.
 */
describe('withdrawing a cancellation', () => {
  it('tells the other party there is nothing left to answer', async () => {
    const { service, notifier } = makeService();
    await service.withdraw('cx-1', BRAND);

    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: CREATOR, key: 'cancellation.withdrawn:cx-1' }),
    );
  });
});
