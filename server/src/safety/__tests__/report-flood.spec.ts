import { BadRequestException } from '@nestjs/common';
import { ReportStatus } from '@prisma/client';

import { SafetyService } from '../safety.service';

/**
 * "One open report at a time" only held against a caller who waited.
 *
 * The count and the create were two statements with nothing between them, so
 * reports sent together all counted zero open ones and all wrote. The rate
 * limiter allows 120 requests a minute, which turns the control that exists to
 * stop report-flooding into the thing that enables it — 120 open reports
 * against one named person, straight into the moderation queue.
 *
 * Proven against a real Postgres while this was written: two concurrent
 * transactions without the lock both created a row; with it, one created and
 * the rest were refused. What this file pins is the part a unit test can own —
 * that the lock is taken, that it is taken *before* the count it protects, and
 * that both live inside the same transaction as the create.
 */

const REPORTER = 'reporter-1';
const SUBJECT = 'subject-1';

function svc(openAlready: number) {
  const order: string[] = [];
  const tx = {
    $executeRaw: jest.fn((strings: TemplateStringsArray) => {
      order.push(String(strings.raw.join('?')).includes('pg_advisory_xact_lock') ? 'lock' : 'raw');
      return Promise.resolve(1);
    }),
    abuseReport: {
      count: jest.fn(() => {
        order.push('count');
        return Promise.resolve(openAlready);
      }),
      create: jest.fn(({ select: _s, data }: any) => {
        order.push('create');
        return Promise.resolve({ id: 'r-1', reason: data.reason, status: ReportStatus.OPEN, createdAt: new Date() });
      }),
    },
  };
  const prisma: any = {
    user: { findUnique: jest.fn().mockResolvedValue({ id: SUBJECT, deletedAt: null }) },
    $transaction: jest.fn((fn: any) => fn(tx)),
  };
  return { s: new SafetyService(prisma), prisma, tx, order };
}

const input = { reason: 'SPAM' as never, detail: 'spam' };

describe('filing a report cannot be raced', () => {
  it('locks the reporter-and-subject pair before it counts, and creates in the same transaction', async () => {
    const { s, prisma, tx, order } = svc(0);

    await s.report(REPORTER, SUBJECT, input);

    // Order is the whole point: a lock taken after the count protects nothing.
    expect(order).toEqual(['lock', 'count', 'create']);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('keys the lock on both parties, so unrelated reports do not queue behind it', async () => {
    const { s, tx } = svc(0);

    await s.report(REPORTER, SUBJECT, input);

    // The tag is interpolated as a parameter, so it arrives in the values.
    const values = tx.$executeRaw.mock.calls[0].slice(1);
    expect(values).toContain(`abuse:${REPORTER}:${SUBJECT}`);
  });

  it('still refuses a second report while one is open', async () => {
    const { s, tx } = svc(1);

    await expect(s.report(REPORTER, SUBJECT, input)).rejects.toThrow(BadRequestException);
    expect(tx.abuseReport.create).not.toHaveBeenCalled();
  });

  it('refuses a report about yourself without writing anything', async () => {
    const { s, tx } = svc(0);

    await expect(s.report(REPORTER, REPORTER, input)).rejects.toThrow(BadRequestException);
    expect(tx.abuseReport.create).not.toHaveBeenCalled();
  });
});
