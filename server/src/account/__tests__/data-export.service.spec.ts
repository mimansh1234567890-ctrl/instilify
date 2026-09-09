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
  const prisma: any = {
    dataExport: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }: any) => ({ id: 'ex-1', ...data })),
      update: jest.fn(async ({ data }: any) => data),
      ...over.dataExport,
    },
    crmContact: { findMany: jest.fn().mockResolvedValue([]) },
    campaign: { findMany: jest.fn().mockResolvedValue([]) },
    transaction: { findMany: jest.fn().mockResolvedValue([]) },
    ...over,
  };
  const tasks = { schedule: jest.fn().mockResolvedValue(undefined) };
  return {
    s: new DataExportService(prisma, storage as any, tasks as any),
    prisma, storage, tasks,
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

  it('allows only one export in flight at a time', async () => {
    const { s } = svc({
      dataExport: { findFirst: jest.fn().mockResolvedValue({ id: 'ex-0', status: 'pending' }) },
    });
    // Otherwise a loop of requests makes the platform build unbounded files.
    await expect(s.request(USER, 'contacts')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('building', () => {
  it('does nothing to a row that is not pending', async () => {
    const { s } = svc({
      dataExport: { findUnique: jest.fn().mockResolvedValue({ id: 'ex-1', status: 'processing' }) },
    });
    // A second worker taking the same row must not build it twice.
    await expect(s.build('ex-1')).resolves.toBe('skipped');
  });

  it('marks the row failed rather than deleting it', async () => {
    const update = jest.fn(async ({ data }: any) => data);
    const { s } = svc({
      dataExport: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ex-1', userId: USER, status: 'pending', type: 'contacts' }),
        update,
      },
      crmContact: { findMany: jest.fn().mockRejectedValue(new Error('db down')) },
    });
    await expect(s.build('ex-1')).rejects.toThrow('db down');
    // Someone who asked for their data deserves to see the attempt failed.
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'failed' }) }),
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
