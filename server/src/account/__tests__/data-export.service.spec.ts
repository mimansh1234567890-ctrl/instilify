import { BadRequestException, NotFoundException } from '@nestjs/common';

import { DataExportService, csvCell, rupees, toCsv } from '../data-export.service';

/**
 * An export is a file about a person, handed to that person. The parts worth
 * pinning are: that it can only ever be their own, that the file cannot be
 * turned into a spreadsheet exploit, that money in it is not mangled, and that
 * a link which has expired stops being a link.
 */

const USER = 'user-1';
const OTHER = 'user-2';

function svc(over: Record<string, any> = {}) {
  const storage = {
    put: jest.fn(async ({ key }: any) => ({ key, size: 10, contentType: 'text/csv' })),
    signedUrl: jest.fn(async (k: string) => `https://signed.example/${k}`),
    delete: jest.fn(),
    name: 'test',
  };
  // `...over` LAST replaces the merged `dataExport` wholesale — the same helper
  // bug that cost a confusing "update is not a function" in the saved-report
  // spec. Other keys spread first; dataExport is merged after.
  const prisma: any = {
    crmContact: { findMany: jest.fn().mockResolvedValue([]) },
    campaign: { findMany: jest.fn().mockResolvedValue([]) },
    transaction: { findMany: jest.fn().mockResolvedValue([]) },
    ...over,
    dataExport: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn(async ({ data }: any) => ({ id: 'ex-1', ...data })),
      update: jest.fn(async ({ data }: any) => data),
      ...over.dataExport,
    },
  };

  const tasks = { schedule: jest.fn().mockResolvedValue(undefined) };
  const config = { get: jest.fn().mockResolvedValue(over.dailyLimit ?? 5) };
  return {
    s: new DataExportService(prisma, storage as any, tasks as any, config as any),
    prisma, storage, tasks, config,
  };
}

describe('the CSV itself', () => {
  it('quotes every cell, so a comma in a name cannot shift a column', () => {
    expect(csvCell('Rao, Ananya')).toBe('"Rao, Ananya"');
  });

  it('doubles an embedded quote rather than ending the field', () => {
    expect(csvCell('he said "no"')).toBe('"he said ""no"""');
  });

  it('defuses a spreadsheet formula', () => {
    // Excel and Sheets execute this in a cell that came from someone's profile.
    expect(csvCell('=HYPERLINK("http://evil","click")')).toMatch(/^"'=HYPERLINK/);
    expect(csvCell('+1234')).toBe(`"'+1234"`);
    expect(csvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
  });

  it('writes a header even when there are no rows', () => {
    // An empty file is indistinguishable from a broken export.
    expect(toCsv([], ['name', 'email'])).toBe('"name","email"\n');
  });

  it('ends with a newline so appending cannot join two rows', () => {
    expect(toCsv([{ a: 1 }], ['a'])).toBe('"a"\n"1"\n');
  });
});

describe('money in an export', () => {
  it('converts paise to rupees without floating point', () => {
    expect(rupees(10000000n)).toBe('100000.00');
    expect(rupees(5643n)).toBe('56.43');
    expect(rupees(7n)).toBe('0.07');
  });

  it('keeps the sign', () => {
    expect(rupees(-4000000n)).toBe('-40000.00');
  });

  it('survives a value too large for a double', () => {
    // Number(paise)/100 loses precision here; integer arithmetic does not.
    expect(rupees(9007199254740993n)).toBe('90071992547409.93');
  });
});

describe('whose data it is', () => {
  it('refuses another person’s export as if it did not exist', async () => {
    const { s } = svc({
      dataExport: { findUnique: jest.fn().mockResolvedValue({ id: 'ex-1', userId: OTHER }) },
    });
    await expect(s.get(USER, 'ex-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a type that is not exportable', async () => {
    const { s } = svc();
    await expect(s.request(USER, 'everything')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('queues the build rather than doing it in the request', async () => {
    const { s, tasks } = svc();
    const row: any = await s.request(USER, 'contacts');
    expect(tasks.schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'data-export',
        payload: { id: row.id },
        // Keyed on the row, so a retried request cannot produce two files.
        idempotencyKey: `data-export:${row.id}`,
      }),
    );
  });

  it('enforces the daily budget an operator can set', async () => {
    const { s } = svc({ dailyLimit: 2, dataExport: { count: jest.fn().mockResolvedValue(2) } });
    // One-in-flight alone lets somebody request hundreds a day, and the
    // setting existed with nothing reading it.
    await expect(s.request(USER, 'contacts')).rejects.toThrow(/2 exports a day/);
  });

  it('allows only one export in flight at a time', async () => {
    const { s } = svc({
      dataExport: { findFirst: jest.fn().mockResolvedValue({ id: 'ex-0', status: 'pending' }) },
    });
    // Otherwise a loop of requests makes the platform build unbounded files.
    await expect(s.request(USER, 'contacts')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('building', () => {
  it('claims the row conditionally, so two workers cannot both build it', async () => {
    const { s } = svc({
      dataExport: {
        // Somebody else took it between the read and the claim.
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    });
    await expect(s.build('ex-1')).resolves.toBe('skipped');
  });

  it('returns a failed build to pending, so the worker can retry it', async () => {
    const update = jest.fn(async ({ data }: any) => data);
    const { s } = svc({
      dataExport: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: 'ex-1', userId: USER, status: 'processing', type: 'contacts' }),
        update,
      },
      crmContact: { findMany: jest.fn().mockRejectedValue(new Error('db down')) },
    });
    await expect(s.build('ex-1')).rejects.toThrow('db down');
    /*
      This asserted `status: 'failed'` — which made the FIRST transient error
      permanent: build() refuses anything not pending, so the worker's retry
      returned 'skipped', the task was marked done, and the idempotency key
      stopped it ever being queued again. The person had to notice and ask
      twice. The scheduler's own attempt limit is where a genuinely failed
      export belongs.
    */
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'pending' } }),
    );
  });
});

describe('the download link', () => {
  const base = {
    id: 'ex-1',
    userId: USER,
    type: 'contacts',
    rowCount: 4,
    fileUrl: 'exports/user-1/ex-1.csv',
    requestedAt: new Date('2026-09-01'),
    completedAt: new Date('2026-09-01'),
  };

  it('is minted per read and never stored', async () => {
    const { s, storage } = svc({
      dataExport: {
        findUnique: jest.fn().mockResolvedValue({
          ...base, status: 'completed', expiresAt: new Date(Date.now() + 3600_000),
        }),
      },
    });
    const out = await s.get(USER, 'ex-1');
    expect(out.downloadUrl).toBe('https://signed.example/exports/user-1/ex-1.csv');
    expect(storage.signedUrl).toHaveBeenCalledWith('exports/user-1/ex-1.csv', 300);
  });

  it('reads as expired, with no link, once the lifetime has passed', async () => {
    const { s, storage } = svc({
      dataExport: {
        findUnique: jest.fn().mockResolvedValue({
          ...base, status: 'completed', expiresAt: new Date(Date.now() - 1000),
        }),
      },
    });
    const out = await s.get(USER, 'ex-1');
    expect(out.status).toBe('expired');
    expect(out.downloadUrl).toBeNull();
    // An old row in a list must not be turned back into a live download.
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });
});

/**
 * Both limits on an export were a read followed by a create.
 *
 * "One at a time" and "five a day" are two counts with nothing holding them,
 * so requests arriving together all saw nothing in flight, all counted the
 * same number for today, and all wrote. The rate limiter is no defence: 120
 * requests a minute against a limit an operator set to five, and an export is
 * not a cheap row — it reads an account's tables to build a file.
 *
 * `DataExport_one_in_flight_per_user` makes the database refuse the second,
 * which closes the daily count with it: two creates cannot both pass a count
 * if only one of them can land. Verified against a real Postgres — four
 * simultaneous creates produced one row and three P2002s, and an export that
 * had finished did not block the next request.
 */
describe('losing the race to start an export', () => {
  const duplicate = Object.assign(new Error('unique'), { code: 'P2002' });

  it('is told an export is already being prepared, not handed a 500', async () => {
    const { s } = svc({ dataExport: { create: jest.fn().mockRejectedValue(duplicate) } });

    await expect(s.request('user-1', 'contacts')).rejects.toThrow(
      /already being prepared/,
    );
  });

  it('does not queue the job it failed to create', async () => {
    const { s, tasks } = svc({ dataExport: { create: jest.fn().mockRejectedValue(duplicate) } });

    await expect(s.request('user-1', 'contacts')).rejects.toThrow();
    expect(tasks.schedule).not.toHaveBeenCalled();
  });

  it('lets any other database error through rather than mislabelling it', async () => {
    const other = Object.assign(new Error('deadlock'), { code: 'P2034' });
    const { s } = svc({ dataExport: { create: jest.fn().mockRejectedValue(other) } });

    await expect(s.request('user-1', 'contacts')).rejects.toThrow('deadlock');
  });

  it('still starts one when nothing is in the way', async () => {
    const { s, tasks } = svc();

    await expect(s.request('user-1', 'contacts')).resolves.toBeDefined();
    expect(tasks.schedule).toHaveBeenCalled();
  });
});
