import { BadRequestException } from '@nestjs/common';

import { ConfigKey, SystemConfigService, isConfigKey, validate } from '../system-config.service';

/**
 * A setting an operator can change without a deploy is a setting nobody
 * reviews, so the parts worth pinning are: that the set is closed, that a bad
 * value cannot get in, that an unreachable table is not an outage, and that a
 * change leaves a name behind.
 */

const ACTOR = 'staff-1';

function svc(over: Record<string, any> = {}) {
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const prisma: any = {
    systemConfig: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(async ({ create, update, where }: any) => ({ key: where.key, ...create, ...update })),
      delete: jest.fn().mockResolvedValue({}),
      ...over.systemConfig,
    },
  };
  return { s: new SystemConfigService(prisma, audit as any), prisma, audit };
}

describe('the set is closed', () => {
  it('recognises only the keys the application reads', () => {
    expect(isConfigKey('announcement')).toBe(true);
    expect(isConfigKey('platform_fee_bps')).toBe(false);
  });

  it('refuses a write to anything else', async () => {
    const { s } = svc();
    // A setting that exists only in the database is one nobody can find.
    await expect(s.set('tds_rate', 10, ACTOR)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('has no money rate among its keys', () => {
    // Both TDS rates shipped wrong once and were caught in a diff. Behind a
    // runtime setting the same mistake is a row nobody reviews.
    const keys = Object.values(ConfigKey).join(' ');
    expect(keys).not.toMatch(/tds|gst|fee|commission/i);
  });
});

describe('validation', () => {
  it('rejects a non-integer where a whole number is required', () => {
    expect(() => validate(ConfigKey.SUPPORT_RESPONSE_HOURS, '12.5')).toThrow(BadRequestException);
  });

  it('holds an integer inside its stated range', () => {
    expect(() => validate(ConfigKey.SUPPORT_RESPONSE_HOURS, 0)).toThrow();
    expect(() => validate(ConfigKey.SUPPORT_RESPONSE_HOURS, 241)).toThrow();
    expect(validate(ConfigKey.SUPPORT_RESPONSE_HOURS, 24)).toBe(24);
  });

  it('keeps the payout floor from stranding ordinary balances', () => {
    // ₹10,000 is the ceiling on the floor.
    expect(() => validate(ConfigKey.MIN_PAYOUT_PAISE, 1_000_001)).toThrow();
    expect(validate(ConfigKey.MIN_PAYOUT_PAISE, 10_000)).toBe(10_000);
  });

  it('rejects an announcement longer than a banner can hold', () => {
    expect(() => validate(ConfigKey.ANNOUNCEMENT, 'x'.repeat(281))).toThrow();
    expect(validate(ConfigKey.ANNOUNCEMENT, '  hello  ')).toBe('hello');
  });

  it('requires an email to look like one', () => {
    expect(() => validate(ConfigKey.SUPPORT_EMAIL, 'not-an-address')).toThrow();
    expect(validate(ConfigKey.SUPPORT_EMAIL, 'help@instilify.com')).toBe('help@instilify.com');
  });
});

describe('reading', () => {
  it('returns the shipped default when there is no row', async () => {
    const { s } = svc();
    await expect(s.get(ConfigKey.SUPPORT_RESPONSE_HOURS)).resolves.toBe(24);
  });

  it('falls back rather than throwing when the table is unreachable', async () => {
    const { s } = svc({
      systemConfig: { findUnique: jest.fn().mockRejectedValue(new Error('db down')) },
    });
    // An unreachable config table must not take a screen down over a support
    // email address.
    await expect(s.get(ConfigKey.SUPPORT_EMAIL)).resolves.toBe('support@instilify.com');
  });

  it('falls back when a row was edited straight in the database to something invalid', async () => {
    const { s } = svc({
      systemConfig: { findUnique: jest.fn().mockResolvedValue({ key: 'support_response_hours', value: 9999 }) },
    });
    await expect(s.get(ConfigKey.SUPPORT_RESPONSE_HOURS)).resolves.toBe(24);
  });

  it('shows an unusable row to the operator rather than hiding it', async () => {
    const { s } = svc({
      systemConfig: {
        findMany: jest.fn().mockResolvedValue([
          { key: 'support_response_hours', value: 9999, updatedAt: new Date() },
        ]),
      },
    });
    const row = (await s.list()).find((r) => r.key === ConfigKey.SUPPORT_RESPONSE_HOURS)!;
    // A row the application is ignoring is what an operator needs told.
    expect(row.usable).toBe(false);
    expect(row.value).toBe(9999);
  });
});

describe('changing one leaves a name behind', () => {
  it('audits the before and after', async () => {
    const { s, audit } = svc({
      systemConfig: { findUnique: jest.fn().mockResolvedValue({ key: 'announcement', value: 'old' }) },
    });
    await s.set('announcement', 'Scheduled maintenance on Sunday', ACTOR);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: ACTOR,
        action: 'system_config.changed',
        resourceId: 'announcement',
        changes: { before: 'old', after: 'Scheduled maintenance on Sunday' },
      }),
    );
  });

  it('resets by removing the row, not by writing the default into it', async () => {
    const { s, prisma } = svc({
      systemConfig: { findUnique: jest.fn().mockResolvedValue({ key: 'announcement', value: 'old' }) },
    });
    const out = await s.reset('announcement', ACTOR);
    expect(prisma.systemConfig.delete).toHaveBeenCalledWith({ where: { key: 'announcement' } });
    // Absence means "as shipped", which is the state the fallback describes.
    expect(out).toEqual({ key: 'announcement', value: '', isDefault: true });
  });
});

/**
 * The guard the integer branch already made, now made for text too.
 *
 * `String()` accepts everything, so an object reached `ANNOUNCEMENT` as the
 * literal "[object Object]" — fifteen characters, comfortably inside the length
 * limit — and the banner then said that to every user who read it.
 */
describe('a text setting is text or it is nothing', () => {
  it.each([
    ['an object', { a: 1 }],
    ['an array', ['a']],
    ['a boolean', true],
  ])('refuses an announcement that is %s', (_label, value) => {
    expect(() => validate(ConfigKey.ANNOUNCEMENT, value)).toThrow(BadRequestException);
  });

  it('refuses an email address that is an object', () => {
    expect(() => validate(ConfigKey.SUPPORT_EMAIL, { a: 1 })).toThrow(BadRequestException);
  });

  it('still takes real text, a number, and a null that clears the setting', () => {
    expect(validate(ConfigKey.ANNOUNCEMENT, '  down for maintenance  ')).toBe('down for maintenance');
    expect(validate(ConfigKey.ANNOUNCEMENT, 7)).toBe('7');
    expect(validate(ConfigKey.ANNOUNCEMENT, null)).toBe('');
  });
});
