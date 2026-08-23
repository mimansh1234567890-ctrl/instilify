import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';

/**
 * The things an operator can stop without a deploy.
 *
 * ── Why a closed set ───────────────────────────────────────────────────
 *
 * `FeatureFlag.key` is a free string, so anything could be written to it. A
 * switch that only exists in the database is one nobody can find in the code,
 * and a typo silently creates a second flag that governs nothing. These are the
 * only keys the application reads; everything else in that table is ignored.
 *
 * ── Why the default is "running" ───────────────────────────────────────
 *
 * A kill switch that fails closed is an outage waiting for a database blip. The
 * absence of a row means normal operation, and stopping something is an
 * explicit act that has to be written down. The cost of that choice is stated
 * plainly: if the flag table is unreachable, a switch that was thrown will not
 * be honoured — so this is a way to stop a problem quickly, not a security
 * boundary. Authorisation stays where it is.
 */
export enum Switch {
  /**
   * New money entering escrow. The first thing to stop if funding is going
   * wrong, and the safest: it blocks new exposure without touching money
   * already held.
   */
  ESCROW_FUNDING = 'escrow_funding',

  /** Money leaving to creators. Stopping this strands balances, so it is worse. */
  PAYOUTS = 'payouts',

  /** Sign-up, for abuse. Existing accounts are unaffected. */
  REGISTRATION = 'registration',
}

/** What the operator sees, and what the refusal says. */
const DESCRIPTIONS: Record<Switch, string> = {
  [Switch.ESCROW_FUNDING]: 'Brands funding new escrow',
  [Switch.PAYOUTS]: 'Creators withdrawing their balance',
  [Switch.REGISTRATION]: 'New account sign-ups',
};

@Injectable()
export class SwitchesService {
  private readonly log = new Logger(SwitchesService.name);

  /**
   * Cached for a few seconds.
   *
   * This is read on the funding path, so an uncached lookup adds a query to
   * every payment. A switch that takes five seconds to take effect is still a
   * switch; one that costs a query per request is a tax.
   */
  private cache = new Map<Switch, { paused: boolean; at: number }>();
  private static readonly TTL_MS = 5_000;

  constructor(private prisma: PrismaService) {}

  /**
   * Whether this is currently stopped.
   *
   * Any failure answers "not stopped". The alternative — refusing when the flag
   * cannot be read — turns a brief database problem into a halt of the whole
   * platform, which is the outage this exists to prevent rather than cause.
   */
  async isPaused(key: Switch): Promise<boolean> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < SwitchesService.TTL_MS) return hit.paused;

    try {
      const row = await this.prisma.featureFlag.findUnique({
        where: { key },
        select: { enabled: true },
      });
      // `enabled` on the row means "this switch is thrown", so an absent row is
      // normal operation.
      const paused = row?.enabled === true;
      this.cache.set(key, { paused, at: Date.now() });
      return paused;
    } catch (err) {
      this.log.error(
        `Could not read switch ${key}; treating as running: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  /** Throws the refusal a user should see, or returns. */
  async assertRunning(key: Switch): Promise<void> {
    if (!(await this.isPaused(key))) return;
    throw new ServiceUnavailableException(
      `${DESCRIPTIONS[key]} is paused right now. Nothing has been lost — please try again shortly.`,
    );
  }

  /** Every switch and its state, for the operations screen. */
  async list() {
    const rows = await this.prisma.featureFlag.findMany({
      where: { key: { in: Object.values(Switch) } },
      select: { key: true, enabled: true, updatedAt: true },
    });
    const byKey = new Map(rows.map((r) => [r.key, r]));

    return Object.values(Switch).map((key) => ({
      key,
      describes: DESCRIPTIONS[key],
      paused: byKey.get(key)?.enabled === true,
      changedAt: byKey.get(key)?.updatedAt ?? null,
    }));
  }

  /**
   * Throws or releases a switch.
   *
   * Upserted, because a switch that has never been thrown has no row. The cache
   * is cleared for this process only — other instances pick it up within the
   * TTL, which is the delay the caching buys and is stated here so nobody
   * expects it to be instant across a fleet.
   */
  async set(key: Switch, paused: boolean, staffId: string) {
    await this.prisma.featureFlag.upsert({
      where: { key },
      create: { key, name: DESCRIPTIONS[key], description: DESCRIPTIONS[key], enabled: paused },
      update: { enabled: paused },
    });
    this.cache.delete(key);

    // Who threw it matters more than most things logged here.
    this.log.warn(`Switch ${key} set to ${paused ? 'PAUSED' : 'running'} by staff ${staffId}`);

    return { key, paused, describes: DESCRIPTIONS[key] };
  }
}
