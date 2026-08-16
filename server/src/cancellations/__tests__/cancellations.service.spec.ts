import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CancellationStatus, EscrowStatus, Prisma } from '@prisma/client';

import { CancellationsService } from '../cancellations.service';
import { ProviderUnknownError } from '../../payments/payment-provider.interface';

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
      payments as never,
    ),
    prisma,
    ledger,
    audit,
    notifier,
    payments,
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

  it('refuses when another request got there first', async () => {
    // Two acceptances arriving together: only one changes a row.
    const { service, payments } = makeService({ claimed: 0 });
    await expect(service.accept('cx-1', CREATOR)).rejects.toThrow(/changed while/i);
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it('asks the provider before touching the ledger', async () => {
    // The dispute path learned this: doing it the other way round ends with a
    // cancelled escrow, a fee taken, and a brand who was never refunded.
    const { service, payments } = makeService();
    await service.accept('cx-1', CREATOR);
    expect(payments.refund.mock.calls[0][0]).toMatchObject({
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
    const { service } = makeService({ escrow: { ...escrow, paymentIntentId: null } });
    await expect(service.accept('cx-1', CREATOR)).rejects.toThrow(/no recorded payment/i);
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
    const { service, payments } = makeService({ escrow: partly, proposal: partProposal });
    await service.accept('cx-1', CREATOR);
    expect(payments.refund.mock.calls[0][0].money.amount).toBe(150_000n);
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
describe('a refund that may already have left', () => {
  const escrow = {
    id: 'esc-1',
    status: EscrowStatus.FUNDED,
    amount: 300_000n,
    creatorAmount: 285_000n,
    platformFee: 15_000n,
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

  const rolledBack = (prisma: any) =>
    prisma.escrow.updateMany.mock.calls.some(
      (c: any[]) => c[0]?.data?.status === EscrowStatus.FUNDED,
    );

  it('records the refund before calling the provider', async () => {
    const { service, prisma } = makeService({ escrow, proposal });
    await service.accept('canc-1', CREATOR);
    expect(prisma.refund.upsert).toHaveBeenCalled();
    const created = prisma.refund.upsert.mock.calls[0][0];
    expect(created.create.amount).toBe(300_000n);
    expect(created.where.idempotencyKey).toBe('deal-cancel:esc-1');
  });

  it('does NOT put the escrow back when the provider accepted and a later step failed', async () => {
    /**
     * The whole bug, in one assertion.
     *
     * A partly-released deal, so the platform has a fee to post *after* the
     * provider call — which is the step that used to fail and trigger the
     * rollback. Nothing was released on the earlier fixtures, so there was no
     * fee, no posting, and nothing to fail.
     */
    const { service, prisma } = makeService({
      escrow: { ...escrow, status: EscrowStatus.PARTIAL_RELEASE, releasedAmount: 142_500n },
      proposal: { ...proposal, proposedRelease: 142_500n, proposedRefund: 150_000n },
      refundStatusAfter: 'PROCESSING',
      ledgerThrows: new Error('database went away'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow();
    expect(rolledBack(prisma)).toBe(false);
  });

  it('does NOT put the escrow back when the provider answer was ambiguous', async () => {
    const { service, prisma } = makeService({
      escrow,
      proposal,
      refundStatusAfter: 'UNKNOWN',
      refundThrows: new ProviderUnknownError('Cashfree POST /refunds', 'no response within 20000ms'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow(/could not be confirmed/i);
    expect(rolledBack(prisma)).toBe(false);
  });

  it('marks an ambiguous refund UNKNOWN rather than failed', async () => {
    // FAILED would say the money is safe. It is not known to be.
    const { service, prisma } = makeService({
      escrow,
      proposal,
      refundStatusAfter: 'UNKNOWN',
      refundThrows: new ProviderUnknownError('Cashfree POST /refunds', 'timeout'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow();
    const update = prisma.refund.update.mock.calls.at(-1)?.[0];
    expect(update.data.status).toBe('UNKNOWN');
    expect(update.data.failureReason).toMatch(/timeout/);
  });

  it('tells the caller the money is being followed up, not lost', async () => {
    const { service } = makeService({
      escrow,
      proposal,
      refundStatusAfter: 'UNKNOWN',
      refundThrows: new ProviderUnknownError('Cashfree POST /refunds', 'timeout'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow(/has not been lost/i);
  });

  it('DOES put the escrow back when the provider definitively refused', async () => {
    // A 4xx with the provider's own reason. Nothing left, so the two parties
    // can fix whatever was wrong and cancel again.
    const { service, prisma } = makeService({
      escrow,
      proposal,
      refundStatusAfter: 'FAILED',
      refundThrows: new Error('order already fully refunded'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow(/already fully refunded/);
    expect(rolledBack(prisma)).toBe(true);
  });

  it('marks a definitive refusal FAILED so it can be retried', async () => {
    const { service, prisma } = makeService({
      escrow,
      proposal,
      refundStatusAfter: 'FAILED',
      refundThrows: new Error('order already fully refunded'),
    });
    await expect(service.accept('canc-1', CREATOR)).rejects.toThrow();
    expect(prisma.refund.update.mock.calls.at(-1)?.[0].data.status).toBe('FAILED');
  });

  it('records acceptance as PROCESSING, never as settled', async () => {
    // Acceptance is a queue acknowledgement. Only the webhook settles it.
    const { service, prisma } = makeService({ escrow, proposal });
    await service.accept('canc-1', CREATOR);
    const update = prisma.refund.update.mock.calls[0]?.[0];
    expect(update.data.status).toBe('PROCESSING');
    expect(update.data.status).not.toBe('SUCCEEDED');
  });

  it('reuses the same refund row on a retry', async () => {
    // Upsert on the deterministic key: two attempts, never two refunds.
    const { service, prisma } = makeService({ escrow, proposal });
    await service.accept('canc-1', CREATOR);
    expect(prisma.refund.upsert.mock.calls[0][0].where.idempotencyKey).toBe('deal-cancel:esc-1');
    expect(prisma.refund.upsert.mock.calls[0][0].update).toEqual({});
  });
});
