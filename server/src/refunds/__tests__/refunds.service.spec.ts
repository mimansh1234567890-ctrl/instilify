import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';

import { ProviderUnknownError } from '../../payments/payment-provider.interface';
import { RefundUnknownError, RefundsService } from '../refunds.service';

/**
 * One refund state machine, exercised through every transition.
 *
 * Cancellation and dispute resolution used to refund a brand two different
 * ways: one with a durable `Refund` row and one without. After the settlement
 * webhook was hardened to require that row, the path without it asked Cashfree
 * for real money and then failed its own webhook forever. The split was the
 * bug, so the state machine lives here and nowhere else.
 *
 *     REQUESTED ──► PROCESSING ──► SUCCEEDED   (webhook only, never here)
 *         │             │
 *         │             └──► UNKNOWN
 *         └──► FAILED
 */
function makeService(
  opts: {
    /** The row `upsert` returns — i.e. what state a retry is coming back to. */
    existing?: { id: string; status: string; amount: bigint };
    refundThrows?: unknown;
    /** For `safeToUndo`: how many rows match REQUESTED/FAILED. */
    undoableCount?: number;
  } = {},
) {
  const prisma: any = {
    refund: {
      upsert: jest.fn().mockResolvedValue(
        opts.existing ?? { id: 'ref-1', status: 'REQUESTED', amount: 300_000n },
      ),
      update: jest.fn().mockResolvedValue({}),
      count: jest.fn().mockResolvedValue(opts.undoableCount ?? 0),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const payments = {
    refund: opts.refundThrows
      ? jest.fn().mockRejectedValue(opts.refundThrows)
      : jest.fn().mockResolvedValue({ providerRef: 'cfrfnd_1' }),
  };
  return {
    service: new RefundsService(prisma as never, audit as never, payments as never),
    prisma,
    audit,
    payments,
  };
}

const request = {
  escrowId: 'esc-1',
  providerRef: 'order_1',
  amount: 300_000n,
  currency: 'INR',
  idempotencyKey: 'deal-cancel:esc-1',
  reason: 'Shelved.',
  actorId: 'brand-1',
};

describe('requesting a refund', () => {
  it('writes the row before it calls the provider', async () => {
    /**
     * The ordering that the whole service exists for.
     *
     * A refund that may have left must never be invisible — before this row
     * existed, a later local failure led a caller to roll its state back on the
     * assumption that nothing had moved.
     */
    const order: string[] = [];
    const { service, prisma, payments } = makeService();
    prisma.refund.upsert.mockImplementation(() => {
      order.push('upsert');
      return Promise.resolve({ id: 'ref-1', status: 'REQUESTED', amount: 300_000n });
    });
    payments.refund.mockImplementation(() => {
      order.push('provider');
      return Promise.resolve({ providerRef: 'cfrfnd_1' });
    });

    await service.request(request);
    expect(order).toEqual(['upsert', 'provider']);
  });

  it('upserts on the caller’s key, so a retry is the same refund', async () => {
    const { service, prisma } = makeService();
    await service.request(request);
    expect(prisma.refund.upsert.mock.calls[0][0].where.idempotencyKey).toBe('deal-cancel:esc-1');
    expect(prisma.refund.upsert.mock.calls[0][0].update).toEqual({});
  });

  it('sends the same key to the provider, so it cannot refund twice', async () => {
    const { service, payments } = makeService();
    await service.request(request);
    expect(payments.refund.mock.calls[0][0].idempotencyKey).toBe('deal-cancel:esc-1');
  });

  it('records acceptance as PROCESSING, never as settled', async () => {
    // Acceptance is a queue acknowledgement. Only the signed webhook settles.
    const { service, prisma } = makeService();
    const out = await service.request(request);
    expect(out.status).toBe('PROCESSING');
    expect(prisma.refund.update.mock.calls[0][0].data.status).toBe('PROCESSING');
    expect(prisma.refund.update.mock.calls[0][0].data.providerRef).toBe('cfrfnd_1');
  });

  it('refuses without a provider reference rather than calling blind', async () => {
    const { service, payments } = makeService();
    await expect(service.request({ ...request, providerRef: null })).rejects.toThrow(
      BadRequestException,
    );
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it('refuses a non-positive amount', async () => {
    const { service } = makeService();
    await expect(service.request({ ...request, amount: 0n })).rejects.toThrow(/positive/i);
  });
});

describe('when the provider does not answer definitively', () => {
  const timeout = new ProviderUnknownError('Cashfree POST /refunds', 'no response within 20000ms');

  it('parks it as UNKNOWN, not FAILED', async () => {
    // FAILED would tell the caller the money is safe. It is not known to be.
    const { service, prisma } = makeService({ refundThrows: timeout });
    await expect(service.request(request)).rejects.toThrow(RefundUnknownError);
    expect(prisma.refund.update.mock.calls[0][0].data.status).toBe('UNKNOWN');
  });

  it('keeps the provider’s own words for the operator', async () => {
    const { service, prisma } = makeService({ refundThrows: timeout });
    await expect(service.request(request)).rejects.toThrow();
    expect(prisma.refund.update.mock.calls[0][0].data.failureReason).toMatch(/no response/);
  });

  it('audits it, because someone has to chase it', async () => {
    const { service, audit } = makeService({ refundThrows: timeout });
    await expect(service.request(request)).rejects.toThrow();
    expect(audit.record.mock.calls[0][0]).toMatchObject({
      action: 'refund.unknown',
      resourceId: 'ref-1',
    });
  });

  it('tells the caller the money is being followed up, not lost', async () => {
    const { service } = makeService({ refundThrows: timeout });
    await expect(service.request(request)).rejects.toThrow(/has not been lost/i);
  });

  it('is a 503, so nothing reads it as a plain failure', async () => {
    const { service } = makeService({ refundThrows: timeout });
    const err = await service.request(request).catch((e) => e);
    expect(err).toBeInstanceOf(ServiceUnavailableException);
  });

  it('refuses to re-request one already parked as UNKNOWN', async () => {
    // An operator may be working on it; a second provider call would overwrite
    // the state they are reasoning about.
    const { service, payments } = makeService({
      existing: { id: 'ref-1', status: 'UNKNOWN', amount: 300_000n },
    });
    await expect(service.request(request)).rejects.toThrow(/already being followed up/i);
    expect(payments.refund).not.toHaveBeenCalled();
  });
});

describe('when the provider definitively refuses', () => {
  const refused = new Error('order already fully refunded');

  it('marks it FAILED so it can be retried', async () => {
    const { service, prisma } = makeService({ refundThrows: refused });
    await expect(service.request(request)).rejects.toThrow(/already fully refunded/);
    expect(prisma.refund.update.mock.calls[0][0].data.status).toBe('FAILED');
  });

  it('audits the refusal', async () => {
    const { service, audit } = makeService({ refundThrows: refused });
    await expect(service.request(request)).rejects.toThrow();
    expect(audit.record.mock.calls[0][0].action).toBe('refund.failed');
  });

  it('lets a retry reuse the same row', async () => {
    const { service, prisma } = makeService({
      existing: { id: 'ref-1', status: 'FAILED', amount: 300_000n },
    });
    const out = await service.request(request);
    expect(out.id).toBe('ref-1');
    expect(prisma.refund.upsert).toHaveBeenCalledTimes(1);
  });
});

describe('a refund already under way', () => {
  it('does not call the provider again when it is PROCESSING', async () => {
    const { service, payments } = makeService({
      existing: { id: 'ref-1', status: 'PROCESSING', amount: 300_000n },
    });
    const out = await service.request(request);
    expect(out.status).toBe('PROCESSING');
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it('does nothing at all when it has already settled', async () => {
    const { service, payments, prisma } = makeService({
      existing: { id: 'ref-1', status: 'SUCCEEDED', amount: 300_000n },
    });
    const out = await service.request(request);
    expect(out.status).toBe('SUCCEEDED');
    expect(payments.refund).not.toHaveBeenCalled();
    expect(prisma.refund.update).not.toHaveBeenCalled();
  });

  it('refuses a retry that changed the amount', async () => {
    // The key identifies the refund. A different figure is a different refund,
    // and silently keeping the old one would return the wrong sum.
    const { service } = makeService({
      existing: { id: 'ref-1', status: 'REQUESTED', amount: 999_999n },
    });
    await expect(service.request(request)).rejects.toThrow(/different amount/i);
  });
});

describe('whether a caller may undo what it claimed', () => {
  it('says yes when nothing was ever recorded', async () => {
    const { service } = makeService();
    await expect(service.safeToUndo(null)).resolves.toBe(true);
  });

  it('says yes for REQUESTED or FAILED', async () => {
    const { service, prisma } = makeService({ undoableCount: 1 });
    await expect(service.safeToUndo('ref-1')).resolves.toBe(true);
    expect(prisma.refund.count.mock.calls[0][0].where.status.in).toEqual(['REQUESTED', 'FAILED']);
  });

  it('says no for anything that may have left', async () => {
    // PROCESSING, UNKNOWN and SUCCEEDED all mean money may be in motion.
    const { service } = makeService({ undoableCount: 0 });
    await expect(service.safeToUndo('ref-1')).resolves.toBe(false);
  });
});
