import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';

import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { EmailService } from './email.service';
import { PendingAuthService } from './pending-auth.service';
import { TwoFactorService } from './two-factor.service';

/**
 * Signing in with a link instead of a password.
 *
 * `MagicLink` has been in the schema since the auth module landed and **nothing
 * has ever written a row**. This is a credential path, so it follows the rules
 * `auth.service.ts` already established rather than inventing its own.
 *
 * ── Why this is offered to accounts with no password ───────────────────
 *
 * `forgotPassword` deliberately refuses Google-only accounts: there is no
 * password to reset, so the flow is meaningless for them. **That reasoning does
 * not transfer here.** A magic link is not password recovery — it is a way to
 * sign in, and refusing it to exactly the accounts that have no password would
 * be backwards. Any account that could otherwise sign in can use one.
 *
 * ── What it must not become ────────────────────────────────────────────
 *
 * **A way past two-factor.** A correct link is the first factor, the same as a
 * correct password. If issuing a session here skipped the second factor, then
 * anyone with access to an inbox would hold a bypass for every account that had
 * carefully turned 2FA on — and the feature would have quietly weakened the
 * accounts that took security most seriously. `consume` returns the same
 * pending ticket `login` does.
 *
 * **A way to test which emails are registered.** `request` answers identically
 * whether or not the account exists, like `forgotPassword`.
 */

/** How long a link is good for. Short: it lives in an inbox. */
const TTL_MINUTES = 15;

/** Requests per email per hour, matching the reset flow's budget. */
const MAX_PER_HOUR = 3;

/**
 * SHA-256, not bcrypt — the same reasoning `auth.service.ts` gives for refresh
 * tokens. The token is 32 random bytes, so there is nothing to brute-force and
 * no reason to pay a work factor. What matters is that a database read cannot
 * hand somebody a usable credential.
 */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function normalise(email: string): string {
  return email.trim().toLowerCase();
}

@Injectable()
export class MagicLinkService {
  private readonly log = new Logger(MagicLinkService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private email: EmailService,
    private twoFactor: TwoFactorService,
    private pending: PendingAuthService,
  ) {}

  /**
   * Send a link, or convincingly appear to.
   *
   * Rate limited **before** anything is written, for the reason the reset flow
   * records: limiting after storing still rotates the stored value, which is a
   * way to invalidate a link somebody else has already been sent.
   */
  async request(rawEmail: string, linkBase: string): Promise<void> {
    const email = normalise(rawEmail);
    if (!email || !email.includes('@')) throw new BadRequestException('Enter an email address');

    /**
     * Counted in Redis for EVERY caller, before the account is looked up.
     *
     * This used to count `MagicLink` rows — and a row is only written for an
     * account that exists. So the budget existed only for real addresses: three
     * requests then a 400 meant "real", four 200s meant "no such account". That
     * is exactly the oracle the docblock above claims to prevent, and it is the
     * reason `forgotPassword` increments its counter before the lookup rather
     * than after.
     */
    const rateKey = `magic:rate:${email}`;
    const attempts = await this.redis.incr(rateKey);
    if (attempts === 1) await this.redis.expire(rateKey, 3600);
    if (attempts > MAX_PER_HOUR) {
      throw new BadRequestException('Too many sign-in links. Please try again in an hour.');
    }

    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, name: true, suspendedAt: true, deletedAt: true },
    });

    // Identical answer whether or not the account exists, and whether or not it
    // is suspended. Saying "no account found" turns this into an enumeration
    // endpoint; saying "suspended" tells a stranger something about somebody.
    if (!user || user.suspendedAt || user.deletedAt) return;

    // randomBytes, not Math.random: this is the only thing between an attacker
    // and an account.
    const token = randomBytes(32).toString('base64url');

    /**
     * Older links for this address are burned as this one is issued.
     *
     * Two live links means two chances for a stale one in an old email to still
     * work — which is exactly what someone reading an inbox backwards is
     * looking for.
     */
    await this.prisma.magicLink.updateMany({
      where: { email, used: false },
      data: { used: true },
    });

    await this.prisma.magicLink.create({
      data: {
        email,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + TTL_MINUTES * 60_000),
      },
    });

    /**
     * The token rides in the FRAGMENT, not the query string.
     *
     * `?token=` lands in browser history, in the frontend's access logs, and in
     * the `Referer` of every third-party asset the landing page loads — and it
     * is a complete first factor for fifteen minutes. A fragment is never sent
     * to a server, so the landing page reads it and POSTs it to
     * `/auth/magic-link/consume` instead.
     */
    const url = `${linkBase.replace(/\/$/, '')}/auth/magic#token=${token}`;

    /**
     * Not awaited, deliberately.
     *
     * Awaiting it made a real account's response carry a full SMTP round trip
     * while an unknown address returned after one indexed SELECT — a timing
     * oracle answering the same question the counter above used to. Failures
     * are logged rather than lost.
     */
    void this.email
      .sendMagicLink(email, url, user.name ?? undefined, TTL_MINUTES)
      .catch((err) => this.log.warn(`Could not send a sign-in link: ${err?.message}`));
  }

  /**
   * Redeem a link.
   *
   * Returns the user to sign in as, or a pending two-factor ticket. It never
   * issues tokens itself — `auth.service.ts` owns session minting, so there is
   * one place where a session can come into existence.
   */
  async consume(token: string): Promise<
    | { userId: string; email: string; role: string }
    | { twoFactorRequired: true; pendingToken: string; expiresIn: number }
  > {
    const INVALID = 'That sign-in link is no longer valid. Please request a new one.';
    if (!token) throw new UnauthorizedException(INVALID);

    const link = await this.prisma.magicLink.findFirst({
      where: { tokenHash: hashToken(token) },
    });

    // One message for expired, used and never-existed alike. Distinguishing
    // them tells somebody holding a stale link which kind of stale it is.
    if (!link || link.used || link.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException(INVALID);
    }

    /**
     * Burned before the account is looked up, and conditionally.
     *
     * `updateMany` with `used: false` in the WHERE is the single-use guarantee:
     * two requests arriving together mean exactly one updates a row, and the
     * other sees a count of zero and is refused. Marking it afterwards would
     * leave a window where both succeed.
     */
    const burn = await this.prisma.magicLink.updateMany({
      where: { id: link.id, used: false },
      data: { used: true },
    });
    if (burn.count === 0) throw new UnauthorizedException(INVALID);

    const user = await this.prisma.user.findFirst({
      where: { email: { equals: link.email, mode: 'insensitive' } },
      select: { id: true, email: true, role: true, suspendedAt: true, deletedAt: true },
    });
    // Suspended between the link being sent and being opened.
    if (!user || user.suspendedAt || user.deletedAt) throw new UnauthorizedException(INVALID);

    // A correct link is the FIRST factor, not the session. See the note above.
    if (await this.twoFactor.isEnabled(user.id)) {
      const { pendingToken, expiresIn } = await this.pending.create(user.id);
      return { twoFactorRequired: true, pendingToken, expiresIn };
    }

    return { userId: user.id, email: user.email, role: user.role };
  }

  /**
   * Housekeeping for links nobody opened.
   *
   * Used rows are kept — they are the record that a sign-in happened this way —
   * but an unopened link past its expiry is only a hash taking up space.
   */
  async purgeExpired(before = new Date()): Promise<number> {
    const { count } = await this.prisma.magicLink.deleteMany({
      where: { used: false, expiresAt: { lt: before } },
    });
    return count;
  }
}
