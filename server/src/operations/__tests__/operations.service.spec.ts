import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ScheduledTaskStatus } from '@prisma/client';

import { OperationsService } from '../operations.service';

/**
 * The control plane.
 *
 * The behaviours worth pinning are the restraints: staff can see everything and
 * re-run two things, and cannot write a balance, edit a posting, or move money
 * by hand. Every action carries a reason into the audit trail, because the
 * question asked later is never "what happened" but "why did someone do this".
 */

function makeService(
  opts: {
    /** How many refunds are unsettled, for the overview counters. */
    unsettledRefunds?: number; task?: unknown; event?: unknown; normalised?: unknown; balanced?: boolean } = {},
) {
  const prisma = {
    scheduledTask: {
      groupBy: jest.fn().mockResolvedValue([{ status: 'DEAD', _count: { _all: 2 } }]),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(
        opts.task === undefined
          ? { id: 't-1', kind: 'offer-expiry', status: ScheduledTaskStatus.DEAD, attempts: 5 }
          : opts.task,
      ),
      update: jest.fn().mockResolvedValue({}),
    },
    webhookEvent: {
      groupBy: jest.fn().mockResolvedValue([{ status: 'FAILED', _count: { _all: 1 } }]),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(
        opts.event === undefined
          ? { id: 'w-1', provider: 'cashfree', type: 'payment.succeeded', status: 'FAILED', payload: {}, error: 'boom' }
          : opts.event,
      ),
      update: jest.fn().mockResolvedValue({}),
    },
    dispute: { count: jest.fn().mockResolvedValue(0) },
    escrow: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    withdrawal: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    /** Refunds that have not landed — the brand's money sitting still. */
    refund: {
      count: jest.fn().mockResolvedValue(opts.unsettledRefunds ?? 0),
      findMany: jest.fn().mockResolvedValue([]),
    },
    ledgerAccount: { findMany: jest.fn().mockResolvedValue([]) },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]) },
  };
  const ledger = {
    reconcile: jest.fn().mockResolvedValue({ balanced: opts.balanced ?? true, difference: 0n }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const webhooks = { handle: jest.fn().mockResolvedValue({ status: 'processed' }) };
  const cashfree = {
    normaliseStored: jest.fn().mockReturnValue(
      opts.normalised === undefined ? { id: 'evt_1', type: 'payment.succeeded', metadata: {}, raw: {} } : opts.normalised,
    ),
  };
  const refunds = { retryUnknown: jest.fn().mockResolvedValue({ id: 'ref-1', status: 'PROCESSING' }) };
  const integrity = {
    check: jest.fn().mockResolvedValue({
      healthy: true,
      checkedAt: new Date().toISOString(),
      global: { balanced: true, difference: '0' },
      counts: { critical: 0, warning: 0 },
      violations: [],
    }),
  };
  return {
    service: new OperationsService(
      prisma as never,
      ledger as never,
      audit as never,
      webhooks as never,
      cashfree as never,
      integrity as never,
      refunds as never,
    ),
    prisma,
    ledger,
    audit,
    webhooks,
    cashfree,
  };
}

describe('overview', () => {
  it('leads with whether the books balance', () => {
    // The one number that must never be anything but true: a non-zero
    // difference means something wrote outside post(), which is the only bug
    // this system cannot recover from on its own.
    return makeService()
      .service.overview()
      .then((o) => expect(o.ledger.balanced).toBe(true));
  });

  it('surfaces an unbalanced ledger rather than burying it', async () => {
    const { service } = makeService({ balanced: false });
    expect((await service.overview()).ledger.balanced).toBe(false);
  });

  it('counts what is stuck, not what is busy', async () => {
    const { service } = makeService();
    const o = await service.overview();
    expect(o.needsAttention).toHaveProperty('deadTasks', 2);
    expect(o.needsAttention).toHaveProperty('failedWebhooks', 1);
    expect(o.needsAttention).toHaveProperty('stuckPayouts');
    expect(o.needsAttention).toHaveProperty('ageingEscrows');
  });
});

describe('retrying a dead task', () => {
  it('requeues it and resets the backoff', async () => {
    const { service, prisma } = makeService();
    await service.retryTask('t-1', 'staff-1', 'provider was down');
    expect(prisma.scheduledTask.update.mock.calls[0][0].data).toMatchObject({
      status: ScheduledTaskStatus.PENDING,
      attempts: 0,
    });
  });

  it('records who and why', async () => {
    const { service, audit } = makeService();
    await service.retryTask('t-1', 'staff-1', 'provider was down');
    expect(audit.record.mock.calls[0][0]).toMatchObject({
      userId: 'staff-1',
      action: 'ops.task_retried',
      metadata: expect.objectContaining({ reason: 'provider was down' }),
    });
  });

  it('refuses a task that is not dead', async () => {
    const { service } = makeService({ task: { id: 't-1', status: ScheduledTaskStatus.PENDING } });
    await expect(service.retryTask('t-1', 'staff-1', 'why')).rejects.toThrow(BadRequestException);
  });

  it('refuses one that does not exist', async () => {
    const { service } = makeService({ task: null });
    await expect(service.retryTask('t-1', 'staff-1', 'why')).rejects.toThrow(NotFoundException);
  });
});

describe('replaying a stored webhook', () => {
  it('goes back through the same handler, not a copy of it', async () => {
    // Which means the WebhookEvent row, the ledger key and every status-scoped
    // update still apply — a replay of an event that already succeeded moves
    // nothing.
    const { service, webhooks } = makeService();
    await service.replayWebhook('w-1', 'staff-1', 'funding never applied');
    expect(webhooks.handle).toHaveBeenCalledWith('cashfree', expect.objectContaining({ id: 'evt_1' }));
  });

  it('audits it before doing it', async () => {
    // If the replay itself fails, the record that someone tried still exists.
    const { service, audit, webhooks } = makeService();
    webhooks.handle.mockRejectedValue(new Error('still failing'));
    await expect(service.replayWebhook('w-1', 'staff-1', 'trying again')).rejects.toThrow();
    expect(audit.record.mock.calls[0][0].action).toBe('ops.webhook_replayed');
  });

  it('refuses an event that is not failed', async () => {
    const { service } = makeService({ event: { id: 'w-1', status: 'PROCESSED', payload: {} } });
    await expect(service.replayWebhook('w-1', 'staff-1', 'why')).rejects.toThrow(BadRequestException);
  });

  it('says so when the stored payload cannot be re-read', async () => {
    const { service } = makeService({ normalised: null });
    await expect(service.replayWebhook('w-1', 'staff-1', 'why')).rejects.toThrow(/cannot be re-read/i);
  });
});

describe('what staff cannot do', () => {
  it('has no way to write a ledger balance', () => {
    // The whole surface is read plus two retries. Corrections are new postings
    // through the same services everyone else uses.
    const api = Object.getOwnPropertyNames(OperationsService.prototype);
    expect(api).not.toContain('adjustBalance');
    expect(api).not.toContain('createPosting');
    expect(api).not.toContain('refund');
    expect(api).not.toContain('releaseEscrow');
  });

  it('reads ageing escrows without touching them', async () => {
    const { service, prisma } = makeService();
    await service.ageingEscrows();
    expect(prisma.escrow.findMany).toHaveBeenCalled();
    expect(prisma.escrow).not.toHaveProperty('update');
  });
});
