import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'crypto';

import { RedisService } from '../common/redis.service';

/**
 * The state between "your password was right" and "here is your session".
 *
 * ── Why this is not a JWT ──────────────────────────────────────────────
 *
 * A signed token cannot be un-issued. This state has to be single-use — once a
 * second factor is accepted the pending proof must stop working, or an attacker
 * who captured it replays it for a second session. Revoking a JWT requires a
 * server-side record anyway, so the record *is* the token: a random opaque
 * value that only means something because Redis is holding it.
 *
 * ── Why Redis rather than a table ──────────────────────────────────────
 *
 * It expires in minutes and nothing needs to read it afterwards. A table would
 * accumulate rows nobody prunes, and — the part that matters — it would be a
 * second long-lived authentication truth sitting beside RefreshToken. This one
 * cannot outlive its TTL even if the code forgets to delete it.
 *
 * Deliberately carries no secret, no role and no permissions: it is a claim
 * ticket for one specific user's second-factor attempt and nothing else. It
 * cannot be presented to a protected endpoint, because it is not a JWT and the
 * guard will not parse it.
 */
@Injectable()
export class PendingAuthService {
  /** Long enough to fetch a code from another device, short enough to matter. */
  private static readonly TTL_SECONDS = 300;

  constructor(private redis: RedisService) {}

  private key(token: string): string {
    return `auth:pending:${token}`;
  }

  /** Issues a ticket bound to one user. */
  async create(userId: string): Promise<{ pendingToken: string; expiresIn: number }> {
    // 32 bytes from the CSPRNG. Guessing is not a threat model at this size,
    // which is what lets the value itself be the whole credential.
    const pendingToken = randomBytes(32).toString('base64url');
    await this.redis.set(
      this.key(pendingToken),
      userId,
      'EX',
      PendingAuthService.TTL_SECONDS,
    );
    return { pendingToken, expiresIn: PendingAuthService.TTL_SECONDS };
  }

  /**
   * Reads the ticket without spending it.
   *
   * Verification can fail — a wrong code should not cost the user their whole
   * pending state and force them back through the password. Spending happens
   * only once a factor has actually been accepted.
   */
  async userFor(pendingToken: string): Promise<string> {
    const userId = await this.redis.get(this.key(pendingToken));
    if (!userId) {
      throw new UnauthorizedException('This sign-in attempt has expired. Please sign in again.');
    }
    return userId;
  }

  /**
   * Spends the ticket, atomically.
   *
   * `DEL` returns the number of keys it actually removed, so of two concurrent
   * requests holding the same ticket exactly one sees 1 and the other sees 0.
   * That is what stops a captured pending token being replayed into a second
   * session the moment the real one completes.
   */
  async consume(pendingToken: string, expectedUserId: string): Promise<void> {
    const stored = await this.redis.get(this.key(pendingToken));
    if (stored !== expectedUserId) {
      throw new UnauthorizedException('This sign-in attempt has expired. Please sign in again.');
    }
    const removed = await this.redis.del(this.key(pendingToken));
    if (removed !== 1) {
      throw new UnauthorizedException('This sign-in attempt has expired. Please sign in again.');
    }
  }
}
