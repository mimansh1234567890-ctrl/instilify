import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';

/**
 * Settings an operator can change without a deploy — and nothing more.
 *
 * ── How this differs from a kill switch ────────────────────────────────
 *
 * `switches.service.ts` already owns the booleans: stop funding, stop payouts,
 * stop sign-ups. This is the other half — the settings that carry a *value*
 * rather than an on/off, which a boolean cannot express: how long a support
 * reply is promised in, the text of an announcement banner, the smallest
 * payout worth processing.
 *
 * `SystemConfig` has been in the schema since the operations module landed and
 * **nothing has ever read or written a row.**
 *
 * ── A closed set, for the same reason ──────────────────────────────────
 *
 * `SystemConfig.key` is a free string and the primary key, so anything could
 * be written to it. A setting that exists only in the database is one nobody
 * can find in the code, and a typo silently creates a second row that governs
 * nothing. These are the only keys the application reads.
 *
 * ── What is deliberately NOT here ──────────────────────────────────────
 *
 * **No rate, threshold or fee that decides an amount of money.** The platform
 * fee, the GST rate and the three TDS rates are not in this table and must not
 * be moved into it. Two reasons, and the second is the real one:
 *
 *   1. They are statutory or contractual, not operational. A TDS rate changes
 *      because Parliament changed it, and that change belongs in a reviewed
 *      commit with the section cited beside it — not in a text box.
 *   2. **A rate that can change silently is the exact bug this codebase has
 *      already paid for twice.** Both TDS rates shipped wrong once — 1% where
 *      the law says 0.1%, and 20% where it says 5%. They were caught because
 *      they were constants somebody could read in a diff. Behind a runtime
 *      setting, the same mistake is a row nobody reviews.
 *
 * Money rates live in `server/src/tax/withholding.ts`, where they are read in
 * a pull request.
 */

/** Every setting the application actually reads. */
export enum ConfigKey {
  /** Shown at the top of the app for everyone. Empty string means no banner. */
  ANNOUNCEMENT = 'announcement',
  /** Where "contact us" goes. */
  SUPPORT_EMAIL = 'support_email',
  /** What support promises, in hours, so one number does not drift across screens. */
  SUPPORT_RESPONSE_HOURS = 'support_response_hours',
  /** Smallest withdrawal worth a provider fee, in paise. */
  MIN_PAYOUT_PAISE = 'min_payout_paise',
  /** How many exports one account may ask for in a day. */
  DAILY_EXPORT_LIMIT = 'daily_export_limit',
}

type Spec =
  | { type: 'string'; max: number; fallback: string; description: string }
  | { type: 'email'; fallback: string; description: string }
  | { type: 'int'; min: number; max: number; fallback: number; description: string };

/**
 * The shape and the default, together.
 *
 * The fallback is what the application uses when the row is missing or
 * unreadable, so **a config table that is down is not an outage** — it is the
 * product behaving as it was shipped. Same reasoning as the kill switches
 * defaulting to "running".
 */
const SPEC: Record<ConfigKey, Spec> = {
  [ConfigKey.ANNOUNCEMENT]: {
    type: 'string',
    max: 280,
    fallback: '',
    description: 'A banner shown to everyone. Leave empty for none.',
  },
  [ConfigKey.SUPPORT_EMAIL]: {
    type: 'email',
    fallback: 'support@instilify.com',
    description: 'Where “contact us” goes.',
  },
  [ConfigKey.SUPPORT_RESPONSE_HOURS]: {
    type: 'int',
    min: 1,
    max: 240,
    fallback: 24,
    description: 'What support promises, in hours.',
  },
  [ConfigKey.MIN_PAYOUT_PAISE]: {
    type: 'int',
    // ₹1 to ₹10,000. A floor above that strands ordinary balances.
    min: 100,
    max: 1_000_000,
    fallback: 10_000,
    description: 'Smallest withdrawal, in paise.',
  },
  [ConfigKey.DAILY_EXPORT_LIMIT]: {
    type: 'int',
    min: 1,
    max: 100,
    fallback: 5,
    description: 'Data exports one account may request per day.',
  },
};

export function isConfigKey(v: string): v is ConfigKey {
  return Object.values(ConfigKey).includes(v as ConfigKey);
}

/** Throws on anything the spec does not allow. Used before a write, never after. */
export function validate(key: ConfigKey, value: unknown): string | number {
  const spec = SPEC[key];

  if (spec.type === 'int') {
    // `Number(String([5]))` is 5, so a one-element array was accepted as an
    // integer. Anything that is not a number or a string is not a value.
    if (typeof value !== 'number' && typeof value !== 'string') {
      throw new BadRequestException(`${key} must be a whole number`);
    }
    const n = typeof value === 'number' ? value : Number(value.trim());
    if (!Number.isInteger(n)) throw new BadRequestException(`${key} must be a whole number`);
    if (n < spec.min || n > spec.max) {
      throw new BadRequestException(`${key} must be between ${spec.min} and ${spec.max}`);
    }
    return n;
  }

  /*
   * The same guard the integer branch above already makes, for the same
   * reason. `String()` accepts everything, so an object reached a text setting
   * as the literal "[object Object]" — fifteen characters, comfortably inside
   * every length limit — and an operator's support banner then said that to
   * every user who read it. Null still clears a setting; a structure is not a
   * value anybody meant to type.
   */
  if (value != null && typeof value !== 'string' && typeof value !== 'number') {
    throw new BadRequestException(`${key} must be text`);
  }
  const s = String(value ?? '').trim();

  if (spec.type === 'email') {
    // Deliberately loose. This is an operator typing their own address, not
    // untrusted input, and an over-strict pattern rejects valid addresses.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
      throw new BadRequestException(`${key} must be an email address`);
    }
    return s;
  }

  if (s.length > spec.max) {
    throw new BadRequestException(`${key} must be ${spec.max} characters or fewer`);
  }
  return s;
}

@Injectable()
export class SystemConfigService {
  private readonly log = new Logger(SystemConfigService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /**
   * One setting, or its shipped default.
   *
   * Never throws. A setting that cannot be read falls back, because the
   * alternative is that an unreachable table takes a screen down over a
   * support email address.
   */
  async get<T extends string | number = string | number>(key: ConfigKey): Promise<T> {
    const spec = SPEC[key];
    try {
      const row = await this.prisma.systemConfig.findUnique({ where: { key } });
      if (!row) return spec.fallback as T;
      // Stored values are validated on write, but a row can also be edited
      // straight in the database — so it is checked again on the way out.
      return validate(key, row.value as unknown) as T;
    } catch (err) {
      this.log.warn(`Falling back for ${key}: ${(err as Error).message}`);
      return spec.fallback as T;
    }
  }

  /** Everything an operator may change, with its current and default value. */
  async list() {
    const rows = await this.prisma.systemConfig.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r]));

    return Object.values(ConfigKey).map((key) => {
      const spec = SPEC[key];
      const row = byKey.get(key);
      let value: unknown = spec.fallback;
      let usable = true;
      if (row) {
        try {
          value = validate(key, row.value as unknown);
        } catch {
          // Shown as unusable rather than hidden: a row the application is
          // ignoring is exactly what an operator needs to be told about.
          value = row.value;
          usable = false;
        }
      }
      return {
        key,
        value,
        usable,
        isDefault: !row,
        default: spec.fallback,
        type: spec.type,
        description: spec.description,
        updatedAt: row?.updatedAt ?? null,
      };
    });
  }

  /**
   * Change a setting. Audited, because an operator changing what the product
   * says or what it will pay out is exactly the kind of act that needs a name
   * attached to it afterwards.
   */
  async set(key: string, value: unknown, actorId: string) {
    if (!isConfigKey(key)) {
      throw new BadRequestException(`Not a setting this application reads: ${key}`);
    }
    const clean = validate(key, value);
    const before = await this.prisma.systemConfig.findUnique({ where: { key } });

    const row = await this.prisma.systemConfig.upsert({
      where: { key },
      create: { key, value: clean as any, description: SPEC[key].description },
      update: { value: clean as any },
    });

    await this.audit.record({
      userId: actorId,
      // Dotted and past-tense, as the audit log's own note asks for.
      action: 'system_config.changed',
      resourceType: 'SystemConfig',
      resourceId: key,
      changes: { before: (before?.value ?? null) as any, after: clean as any },
    });

    return row;
  }

  /** Back to the shipped default, by removing the row rather than writing one. */
  async reset(key: string, actorId: string) {
    if (!isConfigKey(key)) {
      throw new BadRequestException(`Not a setting this application reads: ${key}`);
    }
    const before = await this.prisma.systemConfig.findUnique({ where: { key } });
    if (before) await this.prisma.systemConfig.delete({ where: { key } });

    await this.audit.record({
      userId: actorId,
      action: 'system_config.reset',
      resourceType: 'SystemConfig',
      resourceId: key,
      changes: { before: (before?.value ?? null) as any, after: SPEC[key].fallback as any },
    });

    return { key, value: SPEC[key].fallback, isDefault: true };
  }
}
