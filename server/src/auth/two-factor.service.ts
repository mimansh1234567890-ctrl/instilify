import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NobleCryptoPlugin, ScureBase32Plugin, TOTP } from 'otplib';

import { PrismaService } from '../common/prisma.service';
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
} from './secret-crypto';

/**
 * How many consecutive wrong codes before the account stops answering.
 *
 * Six digits is a million possibilities, which sounds like a lot until you
 * notice a TOTP code is valid for thirty seconds and an attacker can try
 * continuously. The limit is what makes the search space matter.
 */
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

/**
 * One step either side, and no more.
 *
 * Phone clocks drift, so rejecting anything but the current window locks out
 * honest users. Every extra step widens the window an attacker gets to replay
 * a code they observed, so this stays at the smallest value that tolerates
 * real drift.
 */
const DRIFT_STEPS = 1;

@Injectable()
export class TwoFactorService {
  private readonly totp = new TOTP({
    crypto: new NobleCryptoPlugin(),
    base32: new ScureBase32Plugin(),
  });

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  /**
   * The encryption key, or a refusal.
   *
   * Never defaults. A missing key must not degrade into storing or comparing
   * something in the clear -- boot validation already requires it in
   * production, and this is the guard for every other environment.
   */
  private key(): string {
    const key = this.config.get<string>('TWO_FACTOR_ENCRYPTION_KEY');
    if (!key || key.length < 32) {
      throw new BadRequestException('Two-factor authentication is not configured on this server');
    }
    return key;
  }

  /**
   * Begins enrolment. Does **not** enable anything.
   *
   * The secret is generated, encrypted and stored immediately, but `enabled`
   * stays false until the user proves possession by submitting a code. An
   * account that were marked enabled here would be locked out of its own login
   * the moment the user closed the screen without finishing.
   *
   * Re-enrolling replaces the pending secret, which is what lets someone who
   * lost their phone mid-setup start again.
   */
  async beginEnrolment(userId: string, email: string) {
    const existing = await this.prisma.twoFactor.findUnique({ where: { userId } });
    if (existing?.enabled) {
      throw new BadRequestException('Two-factor authentication is already enabled');
    }

    const secret = this.totp.generateSecret();
    const secretEnc = encryptSecret(secret, this.key());

    await this.prisma.twoFactor.upsert({
      where: { userId },
      create: { userId, secretEnc },
      // A fresh enrolment resets everything the previous attempt accumulated.
      update: {
        secretEnc,
        enabled: false,
        verifiedAt: null,
        consumedTotpStep: 0n,
        failedAttempts: 0,
        lockedUntil: null,
        backupCodeHashes: [],
      },
    });

    const uri = await this.totp.toURI({ secret, label: email, issuer: 'Instilify' });

    /**
     * The secret leaves the server exactly here and nowhere else.
     *
     * An authenticator app needs it to compute codes, so enrolment has to
     * return it once. It is never included in profile responses, never
     * returned after `enabled` is true, and never logged -- which is why the
     * verify and status paths below return no secret material at all.
     */
    return { secret, uri };
  }

  /**
   * Completes enrolment by proving possession.
   *
   * Only this turns 2FA on, and only after the same verification path a login
   * uses -- including replay protection, so the code that enabled the factor
   * cannot immediately be replayed to satisfy a login.
   */
  async confirmEnrolment(userId: string, token: string) {
    const record = await this.prisma.twoFactor.findUnique({ where: { userId } });
    if (!record) throw new BadRequestException('Start two-factor setup first');
    if (record.enabled) throw new BadRequestException('Two-factor authentication is already enabled');

    await this.consumeToken(userId, token);

    const codes = generateRecoveryCodes();
    await this.prisma.twoFactor.update({
      where: { userId },
      data: {
        enabled: true,
        verifiedAt: new Date(),
        backupCodeHashes: codes.map(hashRecoveryCode),
      },
    });

    // Shown once. Only hashes are stored, so there is no path that can produce
    // these again -- regeneration issues new ones instead.
    return { recoveryCodes: codes };
  }

  /**
   * Verifies a code and consumes its time step.
   *
   * ── Why the update is conditional ──────────────────────────────────────
   *
   * A TOTP code stays valid for its whole window. Reading `consumedTotpStep`,
   * deciding, then writing it back leaves a gap in which a second request can
   * read the same old value and accept the same code. Two concurrent logins
   * with one shoulder-surfed code would both succeed.
   *
   * So the write is a conditional claim: update the row **only if**
   * `consumedTotpStep` is still what we read. Postgres serialises that, so
   * exactly one of two racing requests changes a row, and the other sees zero
   * rows affected and is refused.
   */
  async consumeToken(userId: string, token: string): Promise<void> {
    const record = await this.prisma.twoFactor.findUnique({ where: { userId } });
    if (!record) throw new UnauthorizedException('Two-factor authentication is not set up');

    if (record.lockedUntil && record.lockedUntil > new Date()) {
      throw new ForbiddenException(
        'Too many incorrect codes. Try again later or use a recovery code.',
      );
    }

    let result: { valid: boolean; timeStep?: number };
    try {
      const secret = decryptSecret(record.secretEnc, this.key());
      result = (await this.totp.verify(token, {
        secret,
        // Rejects anything at or before the step already used.
        afterTimeStep: Number(record.consumedTotpStep),
        epochTolerance: DRIFT_STEPS * 30,
      })) as { valid: boolean; timeStep?: number };
    } catch {
      /**
       * Decryption or a malformed token. Fails closed and counts as an attempt:
       * a wrong key must not read as "no second factor" and let the caller
       * through, and a malformed token must not be a free guess.
       */
      await this.recordFailure(userId, record.failedAttempts);
      throw new UnauthorizedException('That code is not valid');
    }

    if (!result.valid || result.timeStep === undefined) {
      await this.recordFailure(userId, record.failedAttempts);
      throw new UnauthorizedException('That code is not valid');
    }

    const claimed = await this.prisma.twoFactor.updateMany({
      where: { userId, consumedTotpStep: record.consumedTotpStep },
      data: {
        consumedTotpStep: BigInt(result.timeStep),
        failedAttempts: 0,
        lockedUntil: null,
      },
    });

    if (claimed.count === 0) {
      // Another request consumed this step first. Both used the same code, and
      // only one may pass.
      throw new UnauthorizedException('That code is not valid');
    }
  }

  /**
   * Spends a recovery code.
   *
   * The same conditional-claim shape as above: the array is rewritten only if
   * it still holds what we read, so two requests presenting the same code
   * cannot both remove it.
   */
  async consumeRecoveryCode(userId: string, code: string): Promise<void> {
    const record = await this.prisma.twoFactor.findUnique({ where: { userId } });
    if (!record?.enabled) throw new UnauthorizedException('Two-factor authentication is not enabled');

    const presented = hashRecoveryCode(code);
    const remaining = record.backupCodeHashes.filter((h) => h !== presented);

    if (remaining.length === record.backupCodeHashes.length) {
      await this.recordFailure(userId, record.failedAttempts);
      throw new UnauthorizedException('That recovery code is not valid');
    }

    const claimed = await this.prisma.twoFactor.updateMany({
      where: { userId, backupCodeHashes: { equals: record.backupCodeHashes } },
      data: { backupCodeHashes: remaining, failedAttempts: 0, lockedUntil: null },
    });

    if (claimed.count === 0) {
      throw new UnauthorizedException('That recovery code is not valid');
    }
  }

  /** New codes, and the old ones stop working the moment these are written. */
  async regenerateRecoveryCodes(userId: string) {
    const record = await this.prisma.twoFactor.findUnique({ where: { userId } });
    if (!record?.enabled) throw new BadRequestException('Two-factor authentication is not enabled');

    const codes = generateRecoveryCodes();
    await this.prisma.twoFactor.update({
      where: { userId },
      data: { backupCodeHashes: codes.map(hashRecoveryCode) },
    });
    return { recoveryCodes: codes };
  }

  /**
   * Turns 2FA off and leaves nothing behind.
   *
   * The row is deleted rather than flagged: a disabled record still holding a
   * secret and spent recovery codes is a stale credential waiting to be
   * re-enabled by a bug. Step-up is enforced by the caller, not here.
   */
  async disable(userId: string): Promise<void> {
    await this.prisma.twoFactor.deleteMany({ where: { userId } });
  }

  /** Whether the factor is on. Carries no secret material of any kind. */
  async status(userId: string) {
    const record = await this.prisma.twoFactor.findUnique({
      where: { userId },
      select: { enabled: true, verifiedAt: true, backupCodeHashes: true },
    });
    return {
      enabled: record?.enabled ?? false,
      enabledAt: record?.verifiedAt ?? null,
      // A count, never the hashes.
      recoveryCodesRemaining: record?.backupCodeHashes.length ?? 0,
    };
  }

  async isEnabled(userId: string): Promise<boolean> {
    const record = await this.prisma.twoFactor.findUnique({
      where: { userId },
      select: { enabled: true },
    });
    return record?.enabled ?? false;
  }

  private async recordFailure(userId: string, current: number): Promise<void> {
    const next = current + 1;
    await this.prisma.twoFactor.updateMany({
      where: { userId },
      data: {
        failedAttempts: next,
        lockedUntil:
          next >= MAX_FAILED_ATTEMPTS
            ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
            : null,
      },
    });
  }
}

export const TWO_FACTOR_LIMITS = { MAX_FAILED_ATTEMPTS, LOCKOUT_MINUTES, DRIFT_STEPS };
