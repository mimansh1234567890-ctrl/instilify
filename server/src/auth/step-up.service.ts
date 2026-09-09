import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'crypto';

import { RedisService } from '../common/redis.service';

/**
 * The actions worth asking again for.
 *
 * A closed set, checked server-side. If a caller could name the action, a proof
 * obtained for something harmless would authorise something that is not.
 */
export enum StepUpAction {
  /** Turning off the second factor is how an attacker keeps an account. */
  DISABLE_TWO_FACTOR = 'DISABLE_TWO_FACTOR',
  /** New recovery codes are a standing set of bypass credentials. */
  REGENERATE_RECOVERY_CODES = 'REGENERATE_RECOVERY_CODES',
  /** Changes where every future payout lands. */
  CHANGE_PAYOUT_ACCOUNT = 'CHANGE_PAYOUT_ACCOUNT',
  /**
   * Tombstoning the account is the one action with no undo.
   *
   * It was the asymmetry worth closing: a proof was already required to turn
   * the second factor *off*, while deleting the whole account — strictly worse
   * for the person it happens to — needed only the access token.
   */
  DELETE_ACCOUNT = 'DELETE_ACCOUNT',
  /**
   * The export is every piece of personal data in one response, which makes it
   * the highest-value single request in the product for someone holding a
   * stolen token. Reading one campaign is not worth re-asking for; reading
   * everything at once is.
   */
  EXPORT_DATA = 'EXPORT_DATA',
  /**
   * Enrolling or removing a passkey.
   *
   * A passkey is a **standing bypass credential**: once enrolled it signs in on
   * its own, for as long as it exists. That is the same thing
   * `REGENERATE_RECOVERY_CODES` guards, and the asymmetry was live — turning
   * the second factor *off* demanded a proof while adding a permanent way past
   * it needed only a bearer token. Anyone holding a stolen access token for
   * fifteen minutes could enrol their own phone and keep the account after the
   * token expired.
   *
   * Removal is covered by the same action: stripping somebody's devices is how
   * an attacker stops them signing in on the way to replacing them.
   */
  ENROL_PASSKEY = 'ENROL_PASSKEY',
}

/**
 * Proof that the person at the keyboard just re-authenticated.
 *
 * ── What this is for ───────────────────────────────────────────────────
 *
 * An access token is valid for fifteen minutes and cannot be revoked inside
 * that window. That is an acceptable risk for reading a campaign and an
 * unacceptable one for changing the bank account every future payout goes to.
 * Step-up narrows the window for exactly those actions: holding a stolen token
 * is no longer enough, because the attacker also has to produce a factor.
 *
 * ── Shape ──────────────────────────────────────────────────────────────
 *
 * The same reasoning as the pending-auth ticket: an opaque random handle whose
 * meaning lives entirely in Redis. It must be revocable on use, and a signed
 * token cannot be un-issued. The client gets a value that means nothing on its
 * own.
 *
 * The stored record binds the proof to a user *and* an action. A proof minted
 * to disable two-factor must not also move somebody's payouts — those are
 * different decisions and the user only agreed to one of them.
 */
@Injectable()
export class StepUpService {
  /**
   * Long enough to finish a form, short enough that a proof left on a screen is
   * not a standing authorisation.
   */
  private static readonly TTL_SECONDS = 300;

  constructor(private redis: RedisService) {}

  private key(token: string): string {
    return `auth:stepup:${token}`;
  }

  /** Issues a proof for one user and one action. */
  async issue(userId: string, action: StepUpAction) {
    const token = randomBytes(32).toString('base64url');
    // The value carries the binding, so a proof cannot be moved between users
    // or actions without forging a value the server wrote.
    await this.redis.set(
      this.key(token),
      `${userId}:${action}`,
      'EX',
      StepUpService.TTL_SECONDS,
    );
    return {
      stepUpToken: token,
      expiresAt: new Date(Date.now() + StepUpService.TTL_SECONDS * 1000).toISOString(),
    };
  }

  /**
   * Spends a proof, or refuses.
   *
   * ── Why the delete comes first ─────────────────────────────────────────
   *
   * Reading, checking, then deleting is a race: two requests can both read a
   * valid proof and both proceed. `DEL` reports how many keys it removed, so
   * the request that sees 1 is the only one that ever held it. The binding is
   * checked against the value that delete returned us, which is why the read
   * happens through `GETDEL` semantics rather than as a separate step.
   *
   * Every failure raises the same refusal. Distinguishing "expired" from "wrong
   * action" would let a caller probe which proofs exist and what they were for.
   */
  async consume(token: string, userId: string, action: StepUpAction): Promise<void> {
    const DENIED = 'Confirm your identity again to continue';
    if (!token) throw new UnauthorizedException(DENIED);

    // GETDEL is atomic: the value is returned to exactly one caller and the key
    // is gone for everyone else, in a single round trip.
    const stored = await this.redis.getdel(this.key(token));
    if (stored !== `${userId}:${action}`) {
      throw new UnauthorizedException(DENIED);
    }
  }
}
