import { ApplicationStatus, ContractStatus, EscrowStatus, MilestoneStatus, TransactionStatus } from '@prisma/client';

import { TaskHandlersService } from '../task-handlers.service';
import { DAILY_KINDS } from '../task-registry';

/**
 * The jobs.
 *
 * Every assertion here is about restraint: what the scheduler must *not* do.
 * It must not expire an accepted offer, must not declare anyone in breach,
 * must not move money on a timer, and must not rewrite a historical term.
 */
function makeService(opts: Record<string, any> = {}) {
  const prisma = {
    offer: { findUnique: jest.fn().mockResolvedValue(opts.offer ?? null) },
    campaignApplication: {
      findUnique: jest.fn().mockResolvedValue(opts.application ?? null),
      updateMany: jest.fn().mockResolvedValue({ count: opts.appChanged ?? 1 }),
    },
    milestone: { findUnique: jest.fn().mockResolvedValue(opts.milestone ?? null) },
    contract: {
      findUnique: jest.fn().mockResolvedValue(opts.contract ?? null),
      updateMany: jest.fn().mockResolvedValue({ count: opts.contractChanged ?? 1 }),
      update: jest.fn(),
    },
    escrow: { findUnique: jest.fn().mockResolvedValue(opts.escrow ?? null), update: jest.fn(), updateMany: jest.fn() },
    withdrawal: { findUnique: jest.fn().mockResolvedValue(opts.withdrawal ?? null), update: jest.fn(), updateMany: jest.fn() },
    contentLicence: { findUnique: jest.fn().mockResolvedValue(opts.licence ?? null), update: jest.fn() },
    contentPublication: {
      findUnique: jest.fn().mockResolvedValue(
        (opts as any).publication === undefined
          ? {
              id: 'pub-1',
              platform: 'INSTAGRAM',
              url: 'https://instagram.com/p/abc',
              content: { id: 'content-1', creatorId: 'creator-1', campaignId: 'camp-1' },
            }
          : (opts as any).publication,
      ),
    },
    // The reminder reads this to stay quiet once answered, and never writes.
    contentOutcome: {
      // `findFirst`, because `(publicationId, window)` is unique only for the
      // scheduled windows now — MANUAL is outside the partial index so a
      // creator can correct a figure by recording another beside it.
      findFirst: jest.fn().mockResolvedValue((opts as any).existingOutcome ?? null),
      create: jest.fn(),
    },
    ledgerPosting: { create: jest.fn() },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined) };
  const offers = { expireIfDue: jest.fn().mockResolvedValue(opts.expireResult ?? 'expired') };
  const socialSync = { syncAccount: jest.fn().mockResolvedValue(undefined) };
  const exports = { build: jest.fn().mockResolvedValue(opts.exportResult ?? 'built') };
  const metrics = { rollUpYesterday: jest.fn().mockResolvedValue(opts.rolledUp ?? 1) };
  const subscriptions = { reconcile: jest.fn().mockResolvedValue(0) };
  const reports = { sendDue: jest.fn().mockResolvedValue(0) };
  const magic = { purgeExpired: jest.fn().mockResolvedValue(0) };
  const affiliate = { confirmMatured: jest.fn().mockResolvedValue({ confirmed: 0 }) };
  const partnerships = { expireMatured: jest.fn().mockResolvedValue({ expired: 0 }) };
  const integrity = {
    check: jest.fn().mockResolvedValue({
      healthy: true,
      checkedAt: '2026-09-11T00:00:00.000Z',
      global: { balanced: true, difference: '0' },
      counts: { critical: 0, warning: 0 },
      violations: [],
    }),
  };
  const tasks = { schedule: jest.fn().mockResolvedValue(undefined) };
  const commerce = { purgeStale: jest.fn().mockResolvedValue(0) };
  const reporter = { name: 'test', captureException: jest.fn(), captureMessage: jest.fn() };
  return {
    reporter,
    service: new TaskHandlersService(
      prisma as never, audit as never, notifier as never,
      offers as never, socialSync as never, exports as never, metrics as never,
      subscriptions as never, reports as never, magic as never,
      affiliate as never, partnerships as never, integrity as never,
      commerce as never, reporter as never, tasks as never,
    ),
    prisma,
    audit,
    notifier,
    offers,
    socialSync,
    exports,
    metrics,
    subscriptions,
    reports,
    magic,
    affiliate,
    partnerships,
    integrity,
    tasks,
  };
}

const past = new Date(Date.now() - 86_400_000);
const future = new Date(Date.now() + 86_400_000);

describe('offer expiry', () => {
  const offer = {
    applicationId: 'app-1',
    proposedById: 'brand-1',
    application: { creatorId: 'creator-1', campaignId: 'camp-1' },
  };

  it('delegates the rule rather than reimplementing it', async () => {
    const { service, offers } = makeService({ offer });
    await service.run('offer-expiry', { id: 'o1' });
    expect(offers.expireIfDue).toHaveBeenCalledWith('o1');
  });

  it('does nothing to an offer that was already answered', async () => {
    // An accepted offer must never become expired.
    const { service, audit, notifier } = makeService({ expireResult: 'unchanged' });
    expect(await service.run('offer-expiry', { id: 'o1' })).toBe('skipped');
    expect(audit.record).not.toHaveBeenCalled();
    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('records the system as the actor, not a person', async () => {
    // Attributing an automated expiry to the brand who made the offer would be
    // a lie in the one record written to be believed.
    const { service, audit } = makeService({ offer });
    await service.run('offer-expiry', { id: 'o1' });
    expect(audit.record.mock.calls[0][0]).toMatchObject({ userId: null, action: 'offer.expired' });
  });
});

describe('invitation expiry', () => {
  const invitation = {
    id: 'app-1',
    status: ApplicationStatus.NEGOTIATING,
    invitedById: 'brand-1',
    creatorId: 'creator-1',
    campaignId: 'camp-1',
    offers: [],
  };

  it('retires an invitation nobody answered', async () => {
    const { service, prisma } = makeService({ application: invitation });
    expect(await service.run('invitation-expiry', { id: 'app-1' })).toBe('done');
    expect(prisma.campaignApplication.updateMany.mock.calls[0][0].data.status).toBe(
      ApplicationStatus.WITHDRAWN,
    );
  });

  it('leaves an accepted invitation alone', async () => {
    const { service, prisma } = makeService({
      application: { ...invitation, status: ApplicationStatus.ACCEPTED },
    });
    expect(await service.run('invitation-expiry', { id: 'app-1' })).toBe('skipped');
    expect(prisma.campaignApplication.updateMany).not.toHaveBeenCalled();
  });

  it('leaves one with a live offer alone', async () => {
    // A counter-offer on the table means the invitation is still working.
    const { service, prisma } = makeService({
      application: { ...invitation, offers: [{ id: 'o2' }] },
    });
    expect(await service.run('invitation-expiry', { id: 'app-1' })).toBe('skipped');
    expect(prisma.campaignApplication.updateMany).not.toHaveBeenCalled();
  });

  it('ignores an ordinary application that was never an invitation', async () => {
    const { service } = makeService({ application: { ...invitation, invitedById: null } });
    expect(await service.run('invitation-expiry', { id: 'app-1' })).toBe('skipped');
  });
});

describe('milestone reminders', () => {
  const milestone = {
    id: 'ms-1',
    title: 'Draft reel',
    status: MilestoneStatus.IN_PROGRESS,
    dueDate: future,
    creatorId: 'creator-1',
    campaignId: 'camp-1',
    campaign: { brandId: 'brand-1' },
  };

  it('reminds the creator before the date', async () => {
    const { service, notifier } = makeService({ milestone });
    expect(await service.run('milestone-due-soon', { id: 'ms-1' })).toBe('done');
    expect(notifier.notify.mock.calls[0][0].userId).toBe('creator-1');
  });

  it('says nothing about finished work', async () => {
    const { service, notifier } = makeService({
      milestone: { ...milestone, status: MilestoneStatus.APPROVED },
    });
    expect(await service.run('milestone-due-soon', { id: 'ms-1' })).toBe('skipped');
    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('does not invent an OVERDUE state, because the model has none', async () => {
    // Overdue is a derived fact about a date and a status. Adding a status
    // would collide with the transition matrix that governs real work.
    const { service, prisma } = makeService({ milestone: { ...milestone, dueDate: past } });
    await service.run('milestone-overdue', { id: 'ms-1' });
    expect(prisma.milestone.findUnique).toHaveBeenCalled();
    expect((prisma.milestone as any).update).toBeUndefined();
  });

  it('tells both sides a date has passed, and declares nobody in breach', async () => {
    const { service, notifier, audit } = makeService({ milestone: { ...milestone, dueDate: past } });
    expect(await service.run('milestone-overdue', { id: 'ms-1' })).toBe('done');
    expect(notifier.notify).toHaveBeenCalledTimes(2);
    expect(audit.record.mock.calls[0][0].action).toBe('milestone.overdue');
    const bodies = notifier.notify.mock.calls.map((c: any[]) => c[0].body).join(' ');
    expect(bodies).not.toMatch(/breach|default|penalty/i);
  });

  it('does not call approved work overdue', async () => {
    const { service, notifier } = makeService({
      milestone: { ...milestone, dueDate: past, status: MilestoneStatus.APPROVED },
    });
    expect(await service.run('milestone-overdue', { id: 'ms-1' })).toBe('skipped');
    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('nudges the brand about work still waiting', async () => {
    const { service, notifier } = makeService({
      milestone: { ...milestone, status: MilestoneStatus.SUBMITTED },
    });
    expect(await service.run('review-nudge', { id: 'ms-1' })).toBe('done');
    expect(notifier.notify.mock.calls[0][0].userId).toBe('brand-1');
  });

  it('stops nudging once the work has been reviewed', async () => {
    const { service, notifier } = makeService({
      milestone: { ...milestone, status: MilestoneStatus.APPROVED },
    });
    expect(await service.run('review-nudge', { id: 'ms-1' })).toBe('skipped');
    expect(notifier.notify).not.toHaveBeenCalled();
  });
});

describe('contract expiry', () => {
  const contract = {
    id: 'ct-1',
    status: ContractStatus.PENDING_SIGNATURE,
    expiresAt: past,
    brandId: 'brand-1',
    creatorId: 'creator-1',
  };

  it('retires one nobody signed', async () => {
    const { service, prisma } = makeService({ contract });
    expect(await service.run('contract-expiry', { id: 'ct-1' })).toBe('done');
    expect(prisma.contract.updateMany.mock.calls[0][0].data.status).toBe(ContractStatus.TERMINATED);
  });

  it('never tears up a signed contract on a timer', async () => {
    // Money may be held against it, and terminating a live agreement is a
    // decision with consequences that belongs to a person.
    const { service, prisma } = makeService({
      contract: { ...contract, status: ContractStatus.SIGNED },
    });
    expect(await service.run('contract-expiry', { id: 'ct-1' })).toBe('skipped');
    expect(prisma.contract.updateMany).not.toHaveBeenCalled();
  });

  it('never rewrites the terms', async () => {
    const { service, prisma } = makeService({ contract });
    await service.run('contract-expiry', { id: 'ct-1' });
    expect(prisma.contract.update).not.toHaveBeenCalled();
  });
});

describe('escrow ageing', () => {
  const escrow = {
    id: 'esc-1',
    status: EscrowStatus.FUNDED,
    amount: 300_000n,
    releasedAmount: 0n,
    fundedAt: past,
    brandId: 'brand-1',
    campaignId: 'camp-1',
  };

  it('raises a hand', async () => {
    const { service, audit, notifier } = makeService({ escrow });
    expect(await service.run('escrow-ageing', { id: 'esc-1' })).toBe('done');
    expect(audit.record.mock.calls[0][0].action).toBe('escrow.ageing_flagged');
    expect(notifier.notify).toHaveBeenCalled();
  });

  it('MOVES NO MONEY', async () => {
    // A scheduler that could move money on a timer would be a scheduler that
    // could empty an escrow because of a clock bug.
    const { service, prisma } = makeService({ escrow });
    await service.run('escrow-ageing', { id: 'esc-1' });
    expect(prisma.escrow.update).not.toHaveBeenCalled();
    expect(prisma.escrow.updateMany).not.toHaveBeenCalled();
    expect(prisma.ledgerPosting.create).not.toHaveBeenCalled();
  });

  it('ignores an escrow that is already settled', async () => {
    const { service, audit } = makeService({ escrow: { ...escrow, status: EscrowStatus.RELEASED } });
    expect(await service.run('escrow-ageing', { id: 'esc-1' })).toBe('skipped');
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('payout reconciliation', () => {
  const withdrawal = {
    id: 'wd-1',
    status: TransactionStatus.PENDING,
    userId: 'creator-1',
    amount: 285_000n,
    providerTxId: 'tr_1',
    requestedAt: past,
  };

  it('flags a payout that never settled', async () => {
    const { service, audit } = makeService({ withdrawal });
    expect(await service.run('payout-reconciliation', { id: 'wd-1' })).toBe('done');
    expect(audit.record.mock.calls[0][0].action).toBe('payout.reconciliation_needed');
  });

  it('SETTLES NOTHING', async () => {
    // Marking a withdrawal COMPLETED because a timer fired is exactly the
    // defect already removed from this codebase twice: treating a queue
    // acknowledgement as a settlement.
    const { service, prisma } = makeService({ withdrawal });
    await service.run('payout-reconciliation', { id: 'wd-1' });
    expect(prisma.withdrawal.update).not.toHaveBeenCalled();
    expect(prisma.withdrawal.updateMany).not.toHaveBeenCalled();
    expect(prisma.ledgerPosting.create).not.toHaveBeenCalled();
  });

  it('leaves a settled payout alone', async () => {
    const { service, audit } = makeService({
      withdrawal: { ...withdrawal, status: TransactionStatus.COMPLETED },
    });
    expect(await service.run('payout-reconciliation', { id: 'wd-1' })).toBe('skipped');
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('licence expiry', () => {
  const licence = {
    id: 'lic-1',
    expiresAt: past,
    scope: 'BOOST',
    renewedBy: null,
    content: { id: 'content-1', brandId: 'brand-1', creatorId: 'creator-1', campaignId: 'camp-1' },
  };

  it('tells the brand their rights have ended', async () => {
    const { service, notifier } = makeService({ licence });
    expect(await service.run('licence-expiry', { id: 'lic-1' })).toBe('done');
    expect(notifier.notify.mock.calls[0][0].userId).toBe('brand-1');
  });

  it('never rewrites the historical term', async () => {
    // The row IS the record of what was agreed. `expiresAt` already says when
    // it ended; marking it "expired" would destroy the fact it exists to hold.
    const { service, prisma } = makeService({ licence });
    await service.run('licence-expiry', { id: 'lic-1' });
    expect(prisma.contentLicence.update).not.toHaveBeenCalled();
  });

  it('says nothing when the term was renewed', async () => {
    // The rights continue, so this is not an expiry anyone needs telling about.
    const { service, notifier } = makeService({ licence: { ...licence, renewedBy: { id: 'lic-2' } } });
    expect(await service.run('licence-expiry', { id: 'lic-1' })).toBe('skipped');
    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('does nothing before the term is up', async () => {
    const { service, notifier } = makeService({ licence: { ...licence, expiresAt: future } });
    expect(await service.run('licence-expiry', { id: 'lic-1' })).toBe('skipped');
    expect(notifier.notify).not.toHaveBeenCalled();
  });
});

describe('entities that changed or vanished before the task ran', () => {
  it.each([
    ['offer-expiry', 'expireResult', 'missing'],
    ['invitation-expiry', 'application', null],
    ['milestone-due-soon', 'milestone', null],
    ['milestone-overdue', 'milestone', null],
    ['review-nudge', 'milestone', null],
    ['contract-expiry', 'contract', null],
    ['escrow-ageing', 'escrow', null],
    ['payout-reconciliation', 'withdrawal', null],
    ['licence-expiry', 'licence', null],
  ])('%s survives a deleted entity', async (kind, field, value) => {
    const { service } = makeService({ [field]: value });
    await expect(service.run(kind as never, { id: 'gone' })).resolves.toBe('skipped');
  });
});

/**
 * Asking about a post, without answering for the creator.
 *
 * The rule the whole outcome layer rests on: silence never becomes a row. A
 * `views = 0` invented because a timer fired would be indistinguishable from a
 * post that genuinely got no views, and every benchmark built on top of it
 * later would be quietly poisoned.
 */
describe('outcome reminders', () => {
  it('NEVER writes an outcome row', async () => {
    const { service, prisma } = makeService();
    await service.run('content-outcome-t7', { id: 'pub-1' });
    expect(prisma.contentOutcome.create).not.toHaveBeenCalled();
  });

  it('asks the creator instead', async () => {
    const { service, notifier } = makeService();
    await service.run('content-outcome-t7', { id: 'pub-1' });
    expect(notifier.notify.mock.calls[0][0]).toMatchObject({ userId: 'creator-1' });
  });

  it('says nothing has been filled in for them', async () => {
    const { service, notifier } = makeService();
    await service.run('content-outcome-t7', { id: 'pub-1' });
    expect(notifier.notify.mock.calls[0][0].body).toMatch(/nothing is filled in for you/i);
  });

  it('stays quiet once the creator has answered', async () => {
    const { service, notifier } = makeService({ existingOutcome: { id: 'o-1' } });
    const result = await service.run('content-outcome-t7', { id: 'pub-1' });
    expect(result).toBe('skipped');
    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('does nothing for a publication that no longer exists', async () => {
    const { service, notifier } = makeService({ publication: null });
    expect(await service.run('content-outcome-t30', { id: 'pub-1' })).toBe('skipped');
    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('writes no audit row — a question is not an event about the content', async () => {
    const { service, audit } = makeService();
    await service.run('content-outcome-t7', { id: 'pub-1' });
    expect(audit.record).not.toHaveBeenCalled();
  });
});

/**
 * The nightly chain.
 *
 * There is no cron in this deployment: each nightly run is what schedules the
 * next one, so the chain is the feature and a broken link is a job that quietly
 * stops for ever. None of it was covered.
 *
 * The last test here is the one that matters most. `commission-maturity` and
 * `ad-permission-expiry` were written, documented as "run on a schedule", and
 * never registered — so a creator's affiliate commission sat PENDING for ever.
 * Nothing failed, because nothing ran. A kind added to `DAILY_KINDS` without a
 * case in `run` now fails here instead of going unnoticed in production.
 */
describe('the nightly chain', () => {
  const DAY = '2026-09-09';

  it('confirms commissions whose hold has passed', async () => {
    const h = makeService();
    h.affiliate.confirmMatured.mockResolvedValue({ confirmed: 3 });
    await expect(h.service.run('commission-maturity', { id: DAY })).resolves.toBe('done');
    expect(h.affiliate.confirmMatured).toHaveBeenCalled();
  });

  it('expires ad permissions and drops the stored authorisation code', async () => {
    const h = makeService();
    h.partnerships.expireMatured.mockResolvedValue({ expired: 2 });
    await expect(h.service.run('ad-permission-expiry', { id: DAY })).resolves.toBe('done');
    expect(h.partnerships.expireMatured).toHaveBeenCalled();
  });

  it('reports a quiet night as skipped, not as a failure', async () => {
    const h = makeService();
    h.affiliate.confirmMatured.mockResolvedValue({ confirmed: 0 });
    await expect(h.service.run('commission-maturity', { id: DAY })).resolves.toBe('skipped');
  });

  it('queues tomorrow BEFORE doing the work, so a bad night does not end the chain', async () => {
    const h = makeService();
    h.affiliate.confirmMatured.mockRejectedValue(new Error('database went away'));

    await expect(h.service.run('commission-maturity', { id: DAY })).rejects.toThrow('database went away');

    // The successor survives the failure. Without this the chain stops for
    // good the first night anything goes wrong.
    expect(h.tasks.schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'commission-maturity',
        payload: { id: '2026-09-10' },
        idempotencyKey: 'commission-maturity:2026-09-10',
      }),
    );
  });

  it('keys tomorrow on the day, so a retry or a second instance collapses into one task', async () => {
    const h = makeService();
    await h.service.run('ad-permission-expiry', { id: DAY });
    await h.service.run('ad-permission-expiry', { id: DAY });
    const keys = h.tasks.schedule.mock.calls.map((c: any[]) => c[0].idempotencyKey);
    expect(new Set(keys).size).toBe(1);
  });

  it('crosses a month end without inventing the 32nd', async () => {
    const h = makeService();
    await h.service.run('commission-maturity', { id: '2026-09-30' });
    expect(h.tasks.schedule).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { id: '2026-10-01' } }),
    );
  });

  it('EVERY nightly kind is actually handled', async () => {
    for (const kind of DAILY_KINDS) {
      const h = makeService();
      const outcome = await h.service.run(kind, { id: DAY });

      // A kind with no case falls off the end of the switch and returns
      // undefined — the exact shape of the defect this test exists to catch.
      expect(['done', 'skipped']).toContain(outcome);

      // And it must lay the next link, or it runs once and stops.
      expect(h.tasks.schedule).toHaveBeenCalledWith(
        expect.objectContaining({ kind, payload: { id: '2026-09-10' } }),
      );
    }
  });
});

/**
 * The books, checked whether or not anybody is looking.
 *
 * `IntegrityService.check()` runs 18 money invariants and its only caller
 * was a staff route — so nothing watched the money unless a person opened a
 * page. A detector that runs when somebody remembers is not a detector.
 */
describe('the nightly integrity sweep', () => {
  const DAY = '2026-09-09';
  const clean = {
    healthy: true,
    checkedAt: '2026-09-11T00:00:00.000Z',
    global: { balanced: true, difference: '0' },
    counts: { critical: 0, warning: 0 },
    violations: [],
  };

  it('records that it checked, even on a night when nothing was wrong', async () => {
    // "We checked and it was fine" is the claim worth being able to prove.
    const h = makeService();
    await h.service.run('integrity-sweep', { id: DAY });

    expect(h.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ops.integrity_swept',
        userId: null,
        metadata: expect.objectContaining({ healthy: true, critical: 0 }),
      }),
    );
  });

  it('reports a quiet night as skipped, not as a failure', async () => {
    const h = makeService();
    await expect(h.service.run('integrity-sweep', { id: DAY })).resolves.toBe('skipped');
  });

  it('REPAIRS NOTHING', async () => {
    /*
     * Every violation means the books and the world disagree, and a job that
     * "fixed" one at 3am would be writing money decisions with nobody
     * watching. Whether to rebuild a wallet cache from the ledger is still a
     * person's call.
     */
    const h = makeService();
    h.integrity.check.mockResolvedValue({
      ...clean,
      healthy: false,
      counts: { critical: 2, warning: 1 },
      violations: [
        { invariant: 'creator-credit-ownership', severity: 'CRITICAL' },
        { invariant: 'escrow-held-sound', severity: 'CRITICAL' },
        { invariant: 'wallet-cache-drift', severity: 'WARNING' },
      ],
    });

    await h.service.run('integrity-sweep', { id: DAY });

    expect(h.prisma.escrow.update).not.toHaveBeenCalled();
    expect(h.prisma.escrow.updateMany).not.toHaveBeenCalled();
    expect(h.prisma.ledgerPosting.create).not.toHaveBeenCalled();
  });

  it('still queues tomorrow when tonight found something', async () => {
    // A bad night must not be the last night the books are checked.
    const h = makeService();
    h.integrity.check.mockResolvedValue({ ...clean, healthy: false, counts: { critical: 1, warning: 0 } });

    await h.service.run('integrity-sweep', { id: DAY });

    expect(h.tasks.schedule).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'integrity-sweep', payload: { id: '2026-09-10' } }),
    );
  });
});
