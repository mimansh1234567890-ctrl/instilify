import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';

import { normaliseEmail } from '../common/email';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { PendingAuthService } from './pending-auth.service';
import { TwoFactorService } from './two-factor.service';

/**
 * Signing in with a device instead of a secret.
 *
 * `Passkey` has been in the schema since the auth module landed and **nothing
 * has ever written a row**.
 *
 * ── Why a library, and not this file ───────────────────────────────────
 *
 * The verification is CBOR parsing, COSE key decoding, attestation handling and
 * signature checks over a hashed client-data blob. Hand-written, every one of
 * those is a place to be subtly wrong in a way that still returns "valid" —
 * which in an authentication path means an account anybody can open.
 * `@simplewebauthn/server` does the cryptography; this file does the policy.
 *
 * ── A passkey may be enough on its own, and may not ────────────────────
 *
 * `magic-link.service.ts` routes through two-factor unconditionally, because a
 * link in an inbox is one factor. A passkey is different: when the
 * authenticator reports **user verification** — a fingerprint, a face, a device
 * PIN — the ceremony was already something-you-have plus something-you-are, and
 * demanding a TOTP code afterwards is asking for a third factor rather than a
 * second.
 *
 * So the decision is made on what actually happened, not on the feature's name:
 * `userVerified` comes back from the verification and is checked. A passkey
 * that did **not** verify the user falls through to the same two-factor gate
 * every other sign-in uses.
 *
 * ── The counter is the clone check ─────────────────────────────────────
 *
 * Every authenticator keeps a signature counter and increases it each use. A
 * counter that did not move is the signal that the credential was copied — the
 * original keeps counting while the clone repeats a number. Refusing on that is
 * the one protection WebAuthn gives against a stolen credential, and it is
 * useless unless the new value is stored afterwards.
 *
 * Counters of zero are exempt: several authenticators, Apple's included, do not
 * implement one at all and always report 0. Refusing those would refuse most
 * iPhones.
 *
 * ── What cannot be verified from here ──────────────────────────────────
 *
 * `rpID` must equal the site's registered domain, and the app platforms need
 * `apple-app-site-association` and `assetlinks.json` served from it before a
 * passkey works inside the app rather than a browser. This deployment has no
 * verified domain, so **this code has never completed a ceremony against a real
 * authenticator.** The logic and its policy are tested; the round trip is not.
 */

/** How long a challenge is good for. Long enough for a slow fingerprint reader. */
const CHALLENGE_TTL_SECONDS = 300;

/** Nobody needs more than this, and a list has to end somewhere. */
const MAX_PASSKEYS = 10;

@Injectable()
export class PasskeyService {
  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private config: ConfigService,
    private twoFactor: TwoFactorService,
    private pending: PendingAuthService,
  ) {}

  /**
   * The domain a passkey is bound to.
   *
   * A passkey registered against the wrong `rpID` is not merely unusable — it
   * cannot be migrated, because the binding is inside the credential. Getting
   * this wrong once means every key created meanwhile has to be re-enrolled.
   */
  private rp() {
    const origin = this.config.get<string>('PUBLIC_URL', 'https://instilify.com');
    let rpID: string;
    try {
      rpID = new URL(origin).hostname;
    } catch {
      throw new BadRequestException('PUBLIC_URL is not a URL, so passkeys cannot be issued');
    }
    return { rpID, rpName: 'Instilify', origin };
  }

  private challengeKey(userId: string, kind: 'reg' | 'auth') {
    return `passkey:${kind}:${userId}`;
  }

  /** The keys on an account, for a settings screen. Never the public key itself. */
  async list(userId: string) {
    const rows = await this.prisma.passkey.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, deviceName: true, createdAt: true },
    });
    return rows.map((r) => ({
      id: r.id,
      deviceName: r.deviceName ?? 'Unnamed device',
      createdAt: r.createdAt,
    }));
  }

  /** Step one of enrolling: a challenge for this account. */
  async startRegistration(userId: string, email: string) {
    const { rpID, rpName } = this.rp();

    const existing = await this.prisma.passkey.findMany({
      where: { userId },
      select: { credentialId: true },
    });
    if (existing.length >= MAX_PASSKEYS) {
      throw new BadRequestException(`An account may hold ${MAX_PASSKEYS} passkeys.`);
    }

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: email,
      // Stops the same authenticator enrolling twice and leaving the person
      // with two entries they cannot tell apart.
      excludeCredentials: existing.map((c) => ({ id: c.credentialId })),
      authenticatorSelection: {
        residentKey: 'preferred',
        // Preferred, not required: an authenticator without a biometric can
        // still enrol, and the sign-in path asks for a second factor instead.
        userVerification: 'preferred',
      },
    });

    await this.redis.set(
      this.challengeKey(userId, 'reg'),
      options.challenge,
      'EX',
      CHALLENGE_TTL_SECONDS,
    );
    return options;
  }

  /** Step two: check what the device sent back, and keep the key. */
  async finishRegistration(userId: string, response: unknown, deviceName?: string) {
    const { rpID, origin } = this.rp();
    /**
     * GETDEL, not GET-then-DEL.
     *
     * An `await` between the read and the delete is a window: two requests
     * arriving together both read the challenge before either delete lands, and
     * both proceed. `pending-auth.service.ts` already avoids exactly this by
     * branching on the delete's return value, and this file had ignored it.
     */
    const expectedChallenge = await this.redis.getdel(this.challengeKey(userId, 'reg'));
    if (!expectedChallenge) {
      throw new BadRequestException('That enrolment expired. Please start again.');
    }

    const verification = await verifyRegistrationResponse({
      response: response as never,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      /**
       * The library defaults this to `true` and THROWS when the flag is absent.
       * Left at the default, `userVerification: 'preferred'` above was a lie:
       * a PIN-less security key could not enrol at all, and the sign-in path's
       * "fall through to two-factor" branch was unreachable dead code.
       *
       * The decision is made here instead, on what the authenticator actually
       * reported.
       */
      requireUserVerification: false,
    }).catch(() => null);

    if (!verification?.verified || !verification.registrationInfo) {
      throw new BadRequestException('That device could not be registered.');
    }

    const { credential } = verification.registrationInfo;

    return this.prisma.passkey.create({
      data: {
        userId,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: BigInt(credential.counter),
        deviceName: deviceName?.trim().slice(0, 60) || null,
      },
      select: { id: true, deviceName: true, createdAt: true },
    });
  }

  /**
   * Step one of signing in.
   *
   * Keyed on the email so the challenge can be found again, and answering the
   * same shape whether or not the account has any passkeys — otherwise this is
   * a way to test which addresses are enrolled.
   */
  async startAuthentication(email: string) {
    const { rpID } = this.rp();
    const normalised = normaliseEmail(email);

    const user = await this.prisma.user.findFirst({
      where: { email: { equals: normalised, mode: 'insensitive' } },
      select: { id: true },
    });

    /**
     * `allowCredentials` is deliberately omitted.
     *
     * Passing it returned an empty array for an unknown address and a populated
     * one for an enrolled account — so an unauthenticated caller could ask "is
     * this address registered, and with how many devices", and collect stable
     * per-device identifiers usable to correlate one phone across accounts.
     *
     * Leaving it out asks the authenticator for a **discoverable** credential,
     * which is why `residentKey: 'preferred'` is set at enrolment. The response
     * is now byte-identical whether or not the address exists.
     */
    void user;

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'preferred',
    });

    // Stored against the email, because at this point there may be no account
    // and the shape of the answer must not say so.
    await this.redis.set(
      this.challengeKey(normalised, 'auth'),
      options.challenge,
      'EX',
      CHALLENGE_TTL_SECONDS,
    );
    return options;
  }

  /**
   * Step two: verify, check the counter, and decide whether a second factor is
   * still owed.
   */
  async finishAuthentication(email: string, response: unknown): Promise<
    | { userId: string; email: string; role: string }
    | { twoFactorRequired: true; pendingToken: string; expiresIn: number }
  > {
    const INVALID = 'That passkey could not be used to sign in.';
    const { rpID, origin } = this.rp();
    const normalised = normaliseEmail(email);

    // GETDEL — see the note on registration. Without it, two replays of one
    // captured assertion both read the challenge and both mint a session.
    const expectedChallenge = await this.redis.getdel(this.challengeKey(normalised, 'auth'));
    if (!expectedChallenge) throw new UnauthorizedException(INVALID);

    const credentialId = (response as { id?: string })?.id;
    if (!credentialId) throw new UnauthorizedException(INVALID);

    const stored = await this.prisma.passkey.findUnique({
      where: { credentialId },
      include: {
        user: { select: { id: true, email: true, role: true, suspendedAt: true, deletedAt: true } },
      },
    });
    if (!stored || !stored.user) throw new UnauthorizedException(INVALID);
    if (stored.user.suspendedAt || stored.user.deletedAt) throw new UnauthorizedException(INVALID);

    /**
     * The credential must belong to the account the challenge was issued for.
     *
     * The challenge is keyed on the caller's email while the account came only
     * from `response.id`, so the two were never compared. The signature still
     * had to be over that challenge, so this was not directly exploitable — but
     * it removed a layer for nothing.
     */
    if (stored.user.email.toLowerCase() !== normalised) {
      throw new UnauthorizedException(INVALID);
    }

    const verification = await verifyAuthenticationResponse({
      response: response as never,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: stored.credentialId,
        publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
        counter: Number(stored.counter),
      },
      // See the note on registration: the default is `true` and throws, which
      // made the userVerified branch below unreachable.
      requireUserVerification: false,
    }).catch(() => null);

    if (!verification?.verified) throw new UnauthorizedException(INVALID);

    const { newCounter, userVerified } = verification.authenticationInfo;

    /**
     * The clone check.
     *
     * A counter that did not move means the credential was copied: the original
     * keeps counting while the copy repeats a number it has already used.
     * Authenticators that do not implement a counter always report 0, and
     * several common ones do not — refusing those would refuse most iPhones.
     */
    if (Number(stored.counter) > 0 && newCounter <= Number(stored.counter)) {
      /**
       * The account holder is told, and the credential is removed.
       *
       * This threw a 401 and nothing else — WebAuthn's only anti-theft signal
       * firing into a message the attacker sees and the owner never does.
       * Deleting the row makes the clone AND the original stop working, which
       * is the right outcome: one of them is in somebody else's hands and there
       * is no way to tell which.
       */
      await this.prisma.passkey.delete({ where: { id: stored.id } }).catch(() => {});
      await this.prisma.notification
        .create({
          data: {
            userId: stored.user.id,
            type: 'SYSTEM',
            title: 'A passkey was removed for your safety',
            body: `“${stored.deviceName ?? 'A device'}” was used in a way that suggests it was copied, so it has been removed. Sign in with your password and enrol the device again.`,
            data: { reason: 'passkey_counter_regression' },
          },
        })
        .catch(() => {});
      throw new UnauthorizedException(INVALID);
    }

    // Storing the new value is what makes the check mean anything next time.
    await this.prisma.passkey.update({
      where: { id: stored.id },
      data: { counter: BigInt(newCounter) },
    });

    /**
     * Enough on its own — but only if the device actually verified the person.
     *
     * A passkey with user verification is something-you-have plus
     * something-you-are, and asking for a TOTP after it is asking for a third
     * factor. Without it, this was one factor and the usual gate applies.
     */
    if (!userVerified && (await this.twoFactor.isEnabled(stored.user.id))) {
      const { pendingToken, expiresIn } = await this.pending.create(stored.user.id);
      return { twoFactorRequired: true, pendingToken, expiresIn };
    }

    return { userId: stored.user.id, email: stored.user.email, role: stored.user.role };
  }

  /**
   * Forget a device.
   *
   * Removing the last passkey is allowed: a person locking themselves out of a
   * method still has their password, and refusing would strand somebody whose
   * only enrolled device was lost.
   */
  async remove(userId: string, id: string) {
    const { count } = await this.prisma.passkey.deleteMany({ where: { id, userId } });
    if (count === 0) throw new BadRequestException('No such passkey');
    return { deleted: true };
  }
}
