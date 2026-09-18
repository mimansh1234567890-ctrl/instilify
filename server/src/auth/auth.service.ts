import { Injectable, Logger, UnauthorizedException, ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { createHash, randomInt } from 'crypto';
import { hash as bcryptHash, verify as bcryptVerify } from '@node-rs/bcrypt';

/**
 * Password hashing runs on the libuv threadpool, not the event loop.
 *
 * This was `bcryptjs`, the pure-JavaScript implementation. At cost 12 a single
 * hash costs ~785ms of the *one* thread that also serves every other request,
 * and eight concurrent hashes took 10.0s with the event loop stalling for
 * 1546ms at a stretch. The same eight through the native binding take 765ms
 * with a worst-case loop lag of 2ms, because the work happens off-thread.
 *
 * That is not only a latency figure. A login spike starved timers and pending
 * I/O process-wide, which is how a Cashfree webhook or a health probe ends up
 * waiting behind somebody's password. The e2e flake that led here was the same
 * effect: hooks reported "Exceeded timeout of 30000 ms" while Postgres was
 * idle, because the promise had nothing wrong with it except no thread to
 * resolve on.
 *
 * The two formats are interchangeable — each verifies the other's hashes —
 * so stored passwords keep working and reverting stays safe.
 */
/**
 * The password hashing work factor.
 *
 * Twelve everywhere that matters. The end-to-end suite registers and signs in
 * several hundred times against a real server, and at cost 12 that is most of
 * its runtime — tests were failing on a 30-second timeout while every
 * assertion in them passed, and the suite that happened to lose the race
 * changed on every run. A test suite that fails on a busy machine is one people
 * learn to ignore.
 *
 * So a test environment may lower it and nothing else may: a weak cost outside
 * `NODE_ENV=test` throws at import rather than being quietly accepted, which is
 * the same fail-closed shape the metrics token uses. The work factor is a
 * tuning parameter and not behaviour — nothing about hashing changes with it.
 */
export const BCRYPT_COST = resolveBcryptCost();

function resolveBcryptCost(): number {
  const raw = Number(process.env.BCRYPT_COST);
  if (!Number.isInteger(raw) || raw < 4 || raw > 15) return 12;
  if (raw < 12 && process.env.NODE_ENV !== 'test') {
    throw new Error(
      `BCRYPT_COST ${raw} is too weak outside a test environment. Unset it, or set it to 12 or more.`,
    );
  }
  return raw;
}

/**
 * A real hash of a value nobody can log in with, compared against when the
 * email is unknown so that case costs the same as a wrong password.
 *
 * The previous constant was not a valid bcrypt hash, so it was rejected on
 * sight in ~1ms while a genuine mismatch took ~454ms. That 450x gap answered
 * the question the delay exists to hide: whether the account exists at all.
 */
export const ABSENT_ACCOUNT_HASH =
  '$2a$12$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
import { v4 as uuid } from 'uuid';
import { OAuth2Client } from 'google-auth-library';
import { normaliseEmail } from '../common/email';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { EmailService } from './email.service';
import { RevokeReason } from '@prisma/client';
import { PendingAuthService } from './pending-auth.service';
import { SessionsService } from './sessions.service';
import { TwoFactorService } from './two-factor.service';
import { isRegisterableRole } from './registerable-roles';
import { UserRole, AuthProvider } from '@prisma/client';

export type TokenPair = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

/**
 * What primary authentication returns when a second factor is still owed.
 *
 * A distinct shape rather than a TokenPair with a flag, so a caller cannot
 * accidentally treat it as a session: there is no `accessToken` to use.
 */
export type PendingTwoFactor = {
  twoFactorRequired: true;
  pendingToken: string;
  expiresIn: number;
};

export type LoginResult = TokenPair | PendingTwoFactor;

/**
 * SHA-256, not bcrypt.
 *
 * The token is a random UUID, so there is nothing to brute-force and no
 * reason to pay a work factor on every refresh. What matters is that the
 * stored value cannot be presented as a credential.
 */
/**
 * What a session row can be told about the request that created it.
 *
 * The same shape controllers already build for the audit log, so a handler
 * passes the one `ctx(req)` it already has rather than a second thing.
 */
export type SessionMeta = {
  device?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Per-account login limits.
 *
 * Ten failures inside fifteen minutes locks the account for fifteen. Generous
 * enough that a person mistyping a password never notices, tight enough that
 * an online guessing attack is not viable — and short enough that a locked-out
 * user waits rather than contacting support.
 */
const LOGIN_MAX_FAILURES = 10;
const LOGIN_FAIL_WINDOW_SECONDS = 15 * 60;
const LOGIN_LOCK_SECONDS = 15 * 60;


@Injectable()
export class AuthService {
  private readonly log = new Logger(AuthService.name);
  private googleClient?: OAuth2Client;

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private jwt: JwtService,
    private config: ConfigService,
    private emailService: EmailService,
    private twoFactor: TwoFactorService,
    private pending: PendingAuthService,
    private sessions: SessionsService,
  ) {}

  /**
   * Built on first use rather than at boot.
   *
   * GOOGLE_CLIENT_ID is currently empty, and constructing the client anyway
   * meant Google sign-in failed deep inside the library with an opaque error
   * instead of saying it was never configured.
   */
  private getGoogleClient(): OAuth2Client {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    if (!clientId) {
      throw new BadRequestException('Google sign-in is not configured on this server');
    }
    this.googleClient ??= new OAuth2Client(clientId);
    return this.googleClient;
  }

  // ── Email/Password Registration ──

  async register(dto: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
  }): Promise<TokenPair> {
    // Checked here and not only in the DTO. This is the boundary that matters:
    // a caller reaching the service another way must not be able to hand
    // themselves a staff role, and staff powers now include deciding disputes.
    if (!isRegisterableRole(dto.role)) {
      throw new BadRequestException('That role cannot be chosen at sign-up');
    }

    /**
     * Email addresses are matched without case.
     *
     * The unique constraint is case-*sensitive*, so `User@x.com` and
     * `user@x.com` were two different accounts — and a user who signed up with
     * a capital could not log in without it, because login looked the address
     * up exactly as typed. Worse, the second signup succeeded, quietly
     * splitting one person's history across two rows.
     *
     * Stored lowercased from here on, and read case-insensitively so rows
     * created before this still resolve.
     */
    const email = normaliseEmail(dto.email);
    const existing = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (existing) throw new ConflictException('Email already registered');

    if (dto.password.length < 8) throw new BadRequestException('Password must be at least 8 characters');

    const passwordHash = await bcryptHash(dto.password, BCRYPT_COST);
    const handle = await this.generateHandle(dto.name, email);

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        name: dto.name,
        handle,
        role: dto.role,
        provider: AuthProvider.EMAIL,
      },
    });

    // Create role-specific profile
    if (dto.role === UserRole.CREATOR) {
      await this.prisma.creatorProfile.create({ data: { userId: user.id } });
    } else if (dto.role === UserRole.BRAND) {
      await this.prisma.brandProfile.create({ data: { userId: user.id } });
    }

    // Signing up is acceptance of the terms and privacy policy in force at the
    // time, recorded as versioned events rather than a flag so a changed
    // document can later require fresh consent.
    await this.prisma.consentRecord.createMany({
      data: [
        { userId: user.id, type: 'terms', version: process.env.TERMS_VERSION ?? '2026-08-01' },
        { userId: user.id, type: 'privacy', version: process.env.PRIVACY_VERSION ?? '2026-08-01' },
      ],
    });

    // Send welcome email (non-blocking)
    this.emailService.sendWelcome(dto.email, dto.name).catch(err => {
      this.log.error(`Welcome email failed: ${err.message}`);
    });

    return this.issueTokens(user.id, user.email, user.role);
  }

  // ── Email/Password Login ──

  async login(email: string, password: string, meta: SessionMeta = {}): Promise<LoginResult> {
    // One message for every failure. Saying which it was turns login into a way
    // to test whether an email is registered — the same leak forgotPassword
    // had, and the reason the lockout below must answer identically for an
    // account that does not exist.
    const INVALID = 'Incorrect email or password';

    // Per-account lockout, keyed on the email being attempted.
    //
    // The global throttler caps requests per IP; it does nothing about one
    // account being ground down from many addresses, which is exactly how
    // credential stuffing works. This caps attempts against a *single account*
    // regardless of where they come from. Redis-backed, so it survives a
    // restart and holds across instances rather than resetting per process.
    // `normaliseEmail`, not `toLowerCase`: a leading space is a different
    // key and therefore a fresh lockout budget.
    const lockKey = `login:lock:${normaliseEmail(email)}`;
    const failKey = `login:fail:${normaliseEmail(email)}`;
    if (await this.redis.get(lockKey)) {
      // Deliberately the same message and shape as a wrong password: telling an
      // attacker they found a real account worth locking is the enumeration
      // leak this whole path exists to avoid.
      throw new UnauthorizedException(INVALID);
    }

    // Case-insensitive so an address typed with a capital still finds the
    // account it created.
    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });

    if (!user || !user.passwordHash) {
      if (user && !user.passwordHash) {
        // Google-only accounts are worth naming: the user has no password to
        // get wrong, and this reveals nothing they did not already know.
        throw new UnauthorizedException('This account uses Google sign-in. Please use Google to log in.');
      }
      // Hash anyway so a missing account does not return measurably faster
      // than a wrong password.
      await bcryptVerify(password, ABSENT_ACCOUNT_HASH);
      // Counted even for an unknown email, so probing a non-existent account
      // is not measurably cheaper than probing a real one.
      await this.recordLoginFailure(failKey, lockKey);
      throw new UnauthorizedException(INVALID);
    }

    const valid = await bcryptVerify(password, user.passwordHash);
    if (!valid) {
      await this.recordLoginFailure(failKey, lockKey);
      throw new UnauthorizedException(INVALID);
    }

    // A correct password clears the record — a legitimate user who mistyped a
    // few times is not carrying that history around.
    await this.redis.del(failKey);

    /**
     * A suspended account cannot sign in, and is not told why.
     *
     * Checked after the password so a wrong password on a suspended account
     * costs the same as a wrong password on any other — otherwise the refusal
     * arriving faster is itself the answer. `jwt.strategy.ts` refuses the same
     * way on every request, so an existing token stops working at once rather
     * than lasting until it expires.
     *
     * Deleted accounts fall out earlier: `findFirst` above already excludes
     * nothing, so this is the one place both are decided for a fresh sign-in.
     */
    if (user.suspendedAt || user.deletedAt) {
      throw new UnauthorizedException(INVALID);
    }

    /**
     * A correct password is the first factor, not the session.
     *
     * Issuing tokens here and asking for a code afterwards would make the
     * second factor advisory: the caller already holds everything it needs and
     * can simply not ask. The pending ticket carries no privileges, so the only
     * way forward is to present the factor.
     */
    if (await this.twoFactor.isEnabled(user.id)) {
      const { pendingToken, expiresIn } = await this.pending.create(user.id);
      return { twoFactorRequired: true, pendingToken, expiresIn };
    }

    return this.issueTokens(user.id, user.email, user.role, meta);
  }

  /**
   * Checks a factor for step-up, without minting a session.
   *
   * ── The policy, and why ────────────────────────────────────────────────
   *
   * With two-factor on, only TOTP or a recovery code will do. Accepting a
   * password as well would mean the strongest thing protecting the account can
   * be removed using the weakest thing the attacker most likely already has --
   * which is precisely the account-takeover this feature exists to stop.
   *
   * Without two-factor, the password is the only factor the user has, and it is
   * strictly more than the stolen access token alone. That is the fallback, and
   * it is deliberately not offered to accounts that have a second factor.
   *
   * Verification reuses TwoFactorService, so the replay claim, the lockout and
   * one-time recovery codes all apply here exactly as they do at login.
   */
  async verifyStepUpFactor(
    userId: string,
    proof: { code?: string; recoveryCode?: string; password?: string },
  ): Promise<void> {
    if (await this.twoFactor.isEnabled(userId)) {
      if (proof.recoveryCode) return this.twoFactor.consumeRecoveryCode(userId, proof.recoveryCode);
      if (proof.code) return this.twoFactor.consumeToken(userId, proof.code);
      throw new UnauthorizedException('Enter a code from your authenticator app or a recovery code');
    }

    if (!proof.password) throw new UnauthorizedException('Enter your password to continue');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.passwordHash || !(await bcryptVerify(proof.password, user.passwordHash))) {
      throw new UnauthorizedException('Incorrect password');
    }
  }

  /**
   * Turns a pending ticket plus a second factor into a real session.
   *
   * The ticket is spent only after the factor is accepted: a wrong code should
   * cost an attempt, not send the user back through their password. Spending is
   * atomic, so a captured ticket cannot be replayed into a second session
   * alongside the real one.
   */
  async completeTwoFactor(
    pendingToken: string,
    proof: { code?: string; recoveryCode?: string },
  ): Promise<TokenPair> {
    const userId = await this.pending.userFor(pendingToken);

    if (proof.recoveryCode) {
      await this.twoFactor.consumeRecoveryCode(userId, proof.recoveryCode);
    } else if (proof.code) {
      await this.twoFactor.consumeToken(userId, proof.code);
    } else {
      throw new UnauthorizedException('Enter a code from your authenticator app or a recovery code');
    }

    await this.pending.consume(pendingToken, userId);

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Account not found');
    return this.issueTokens(user.id, user.email, user.role);
  }

  /**
   * Counts a failed attempt and locks the account once there have been too
   * many.
   *
   * A temporary lock, never permanent: a permanent one hands an attacker a
   * denial-of-service against any account whose email they know. The window
   * expires on its own, so there is no support path needed to get back in.
   */
  private async recordLoginFailure(failKey: string, lockKey: string): Promise<void> {
    const attempts = await this.redis.incr(failKey);
    if (attempts === 1) await this.redis.expire(failKey, LOGIN_FAIL_WINDOW_SECONDS);
    if (attempts >= LOGIN_MAX_FAILURES) {
      await this.redis.set(lockKey, '1', 'EX', LOGIN_LOCK_SECONDS);
      await this.redis.del(failKey);
    }
  }

  // ── Google OAuth ──

  /**
   * `role` applies to a *new* account only.
   *
   * Google signup hardcoded a creator profile and never set a role, so every
   * brand who used the Google button got a creator account and a dead end: they
   * could not create a campaign, and the only way out was a second account with
   * a different email. An existing user's role is never changed by signing in —
   * that would let anyone flip their own account type at will.
   */
  async googleAuth(idToken: string, role?: UserRole): Promise<(TokenPair | PendingTwoFactor) & { isNew: boolean }> {
    const ticket = await this.getGoogleClient().verifyIdToken({
      idToken,
      audience: this.config.get('GOOGLE_CLIENT_ID'),
    });
    const payload = ticket.getPayload();
    if (!payload?.email) throw new UnauthorizedException('Invalid Google token');

    // Same normalisation as password signup, or a Google token carrying a
    // capitalised address creates a second account for someone who already has
    // one.
    /**
     * Google must have verified the address before it can identify anybody.
     *
     * `email_verified` was read only when creating a new user, so an existing
     * account was matched on the address alone. A Google token carrying an
     * unverified address — which some Workspace and federated configurations
     * will issue — therefore signed the holder straight into whatever password
     * account already used that address, with no password and no consent. That
     * is account takeover, and it needs no unusual capability beyond getting
     * Google to mint a token for an address you do not own.
     *
     * Checked before the lookup rather than inside the create branch, because
     * the lookup is the step that decides whose account this is.
     */
    if (!payload.email_verified) {
      throw new UnauthorizedException(
        'Google has not verified this email address, so it cannot be used to sign in',
      );
    }

    const googleEmail = normaliseEmail(payload.email);
    let user = await this.prisma.user.findFirst({
      where: { email: { equals: googleEmail, mode: 'insensitive' } },
    });
    let isNew = false;

    if (!user) {
      isNew = true;
      const handle = await this.generateHandle(payload.name || '', googleEmail);
      // Creator is the default because it is the larger side of the
      // marketplace, not because it is the only one.
      const newRole = role === UserRole.BRAND ? UserRole.BRAND : UserRole.CREATOR;
      user = await this.prisma.user.create({
        data: {
          email: googleEmail,
          name: payload.name || 'User',
          handle,
          avatarUrl: payload.picture,
          provider: AuthProvider.GOOGLE,
          providerId: payload.sub,
          verified: true,
          role: newRole,
        },
      });
      // The matching profile row, whichever side they joined as. A brand was
      // getting a creatorProfile and no brandProfile at all.
      if (newRole === UserRole.BRAND) {
        await this.prisma.brandProfile.create({ data: { userId: user.id } });
      } else {
        await this.prisma.creatorProfile.create({ data: { userId: user.id } });
      }

      // Send welcome email (non-blocking). Logged rather than swallowed: the
      // email/password path already logs this, and a silently discarded
      // failure here meant a broken mail service was invisible to anyone who
      // signed up with Google.
      this.emailService.sendWelcome(payload.email, payload.name || 'User').catch((err) => {
        this.log.error(`Welcome email failed: ${err.message}`);
      });
    }

    /**
     * Google proves who you are; it does not prove you hold the second factor.
     *
     * Without this branch an account with 2FA enabled could be entered through
     * OAuth alone, which makes the factor optional in exactly the way an
     * attacker would choose. A verified Google identity is a first factor here,
     * the same as a correct password.
     */
    if (await this.twoFactor.isEnabled(user.id)) {
      const { pendingToken, expiresIn } = await this.pending.create(user.id);
      return { twoFactorRequired: true, pendingToken, expiresIn, isNew };
    }

    const tokens = await this.issueTokens(user.id, user.email, user.role);
    return { ...tokens, isNew };
  }

  /**
   * A session for an identity another factor has already established.
   *
   * `MagicLinkService` verifies a link and checks two-factor, but does not mint
   * anything — session creation stays in this file so there is exactly one
   * place a session can come into existence, and one place to change if that
   * ever needs auditing or shortening.
   */
  async sessionFor(userId: string): Promise<TokenPair> {
    /**
     * The email and role are RE-READ, not taken from the caller.
     *
     * This took all three as arguments and passed them straight into the JWT —
     * so a future call site of the shape `sessionFor(req.body.userId, …)` would
     * have been a complete impersonation endpoint, with a caller-chosen role in
     * the token. The gates are re-run here too, so a suspension between the
     * first factor and this call is honoured rather than raced.
     */
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, suspendedAt: true, deletedAt: true },
    });
    if (!user || user.suspendedAt || user.deletedAt) {
      throw new UnauthorizedException('That account cannot sign in.');
    }
    return this.issueTokens(user.id, user.email, user.role);
  }

  // ── Forgot Password ──

  async forgotPassword(rawEmail: string): Promise<void> {
    /*
     * Normalised before it becomes a key.
     *
     * Every key in this flow was built from the address exactly as typed while
     * the account lookup normalised it — so `riya@x.com` and `Riya@x.com` found
     * the same person and got a budget each. Case alone multiplies the hourly
     * allowance by two to the power of the letters in the address, which is a
     * way to put thousands of reset emails into somebody's inbox with our SMTP
     * reputation behind them. It also broke the honest case: a code requested
     * under one spelling could not be verified under another, and the answer
     * was "OTP expired" forever.
     */
    const email = normaliseEmail(rawEmail);

    // Rate limit first. Doing it after storing meant a limited request still
    // rotated the stored OTP, invalidating a code the user had already been
    // sent — a way to break someone else's reset.
    const rateKey = `otp:rate:${email}`;
    const attempts = await this.redis.incr(rateKey);
    if (attempts === 1) await this.redis.expire(rateKey, 3600);
    if (attempts > 3) {
      throw new BadRequestException('Too many reset attempts. Please try again in an hour.');
    }

    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });

    // Answer identically whether or not the account exists. Saying "no account
    // found" turns this endpoint into a way to test which emails are
    // registered.
    if (!user || !user.passwordHash) return;

    // crypto.randomInt, not Math.random: Math.random is a predictable PRNG and
    // this is the only thing standing between an attacker and an account.
    const otp = String(randomInt(100000, 1000000));

    await this.redis.set(`otp:reset:${email}`, otp, 'EX', 600);
    // Fresh code, fresh attempt budget.
    await this.redis.del(`otp:tries:${email}`);

    /*
     * A mail failure must not answer differently from an unknown account.
     *
     * This was awaited bare, so an unreachable SMTP server turned a real
     * address into a 500 while an unknown one still returned 201 — which is
     * precisely the oracle the comment above exists to prevent, handed over by
     * an outage rather than by the code. `sendWelcome` has always caught its
     * own failure for the same reason; this one did not.
     *
     * The code stays in Redis. A send that failed may still have been
     * delivered, and throwing away a code somebody is holding is worse than
     * leaving one nobody uses — it expires in ten minutes either way.
     */
    try {
      await this.emailService.sendOTP(email, otp, user.name);
    } catch (err) {
      this.log.error(
        `Reset code for ${user.id} could not be sent: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // ── Verify OTP ──

  async verifyOtp(rawEmail: string, otp: string): Promise<{ valid: boolean }> {
    // The same address the code was stored under, however this one was typed.
    const email = normaliseEmail(rawEmail);
    const key = `otp:reset:${email}`;
    const stored = await this.redis.get(key);

    if (!stored) throw new BadRequestException('OTP expired. Please request a new one.');

    // A 6-digit code is a million guesses, and nothing capped how many could
    // be tried inside the 10-minute window. Five wrong answers burns the code.
    const triesKey = `otp:tries:${email}`;
    const tries = await this.redis.incr(triesKey);
    if (tries === 1) await this.redis.expire(triesKey, 600);
    if (tries > 5) {
      await this.redis.del(key);
      throw new BadRequestException('Too many incorrect codes. Request a new one.');
    }

    if (stored !== otp) throw new BadRequestException('Invalid code. Please check and try again.');
    await this.redis.del(triesKey);

    // Mark OTP as verified (don't delete yet — needed for reset)
    await this.redis.set(`otp:verified:${email}`, 'true', 'EX', 300); // 5 min to complete reset

    return { valid: true };
  }

  // ── Reset Password ──

  async resetPassword(rawEmail: string, otp: string, newPassword: string): Promise<void> {
    const email = normaliseEmail(rawEmail);

    // Verify OTP is still valid and was verified
    const verified = await this.redis.get(`otp:verified:${email}`);
    const storedOtp = await this.redis.get(`otp:reset:${email}`);

    if (!verified || !storedOtp || storedOtp !== otp) {
      throw new BadRequestException('Session expired. Please start the password reset process again.');
    }

    if (newPassword.length < 8) throw new BadRequestException('Password must be at least 8 characters');

    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (!user) throw new NotFoundException('User not found');

    const passwordHash = await bcryptHash(newPassword, BCRYPT_COST);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    // Clean up Redis
    await this.redis.del(`otp:reset:${email}`);
    await this.redis.del(`otp:verified:${email}`);
    await this.redis.del(`otp:rate:${email}`);

    // Invalidate all existing refresh tokens (force re-login everywhere)
    await this.prisma.refreshToken.deleteMany({ where: { userId: user.id } });
  }

  /**
   * Changing your password while signed in.
   *
   * The only route to a new password was the forgot-password OTP, so a user who
   * knew their password and simply wanted to change it had to pretend they had
   * lost it and wait for an email. The account-security screen said the feature
   * did not exist, which was true and is a strange thing for a security screen
   * to have to admit.
   *
   * The current password is required — a stolen session should not be enough to
   * take the account permanently. Every refresh token is then revoked, which is
   * the point of changing a password: if someone else had a session, it dies
   * here.
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    if (newPassword.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true },
    });
    if (!user) throw new NotFoundException('User not found');

    // A Google account has no password to change, and telling them to enter
    // their current one would be a puzzle with no answer.
    if (!user.passwordHash) {
      throw new BadRequestException(
        'This account signs in with Google, so it has no password to change',
      );
    }

    const matches = await bcryptVerify(currentPassword, user.passwordHash);
    if (!matches) throw new UnauthorizedException('That is not your current password');

    if (await bcryptVerify(newPassword, user.passwordHash)) {
      throw new BadRequestException('The new password must be different from the current one');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcryptHash(newPassword, BCRYPT_COST) },
    });

    // Everything else signed in as this user is now signed out.
    await this.prisma.refreshToken.deleteMany({ where: { userId: user.id } });
  }

  // ── Refresh Token ──

  async refreshTokens(refreshToken: string, meta: SessionMeta = {}): Promise<TokenPair> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { user: true },
    });

    if (!stored) throw new UnauthorizedException('Invalid or expired refresh token');

    // A token that was already rotated is being presented again. The holder of
    // the real one rotated it, so this is a copy — either the thief's or the
    // victim's. There is no way to tell which, so every session for this user
    // ends and both have to sign in again.
    //
    // Rotation used to delete the old row, which made this indistinguishable
    // from an expired token: the theft looked like a stale login and the
    // attacker's freshly rotated token kept working.
    if (stored.revokedAt) {
      /**
       * Why it was revoked decides what happens now.
       *
       * A device the user deliberately signed out is not evidence of anything:
       * they asked for exactly this. Ending their other sessions because that
       * device retried once would make "sign this device out" behave like
       * "sign out everywhere", which is both surprising and a denial-of-service
       * a user can inflict on themselves.
       *
       * Everything else — a rotated token reappearing, a token already known to
       * be replayed, and null for rows written before this column existed — is
       * a credential in circulation that should not be. Those keep the original
       * behaviour: end every remaining session, because there is no way to tell
       * the thief's copy from the victim's.
       */
      if (stored.revokedReason !== RevokeReason.USER_REVOKED) {
        await this.prisma.refreshToken.updateMany({
          where: { userId: stored.userId, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: RevokeReason.REPLAY },
        });
        // The presented token is now known to be replayed, not merely rotated.
        await this.prisma.refreshToken.update({
          where: { id: stored.id },
          data: { revokedReason: RevokeReason.REPLAY },
        });
      }
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (stored.expiresAt < new Date()) {
      // Expiry is not a security event; nothing was misused.
      await this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date(), revokedReason: RevokeReason.ROTATED },
      });
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // Rotate: mark the old one used rather than removing it, so replaying it
    // is detectable above.
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date(), revokedReason: RevokeReason.ROTATED },
    });
    return this.issueTokens(stored.user.id, stored.user.email, stored.user.role, meta);
  }

  // ── Logout ──

  async logout(refreshToken: string): Promise<void> {
    // Signing out is the user's own decision, so this token reappearing later
    // must not be read as theft.
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: RevokeReason.USER_REVOKED },
    });
  }

  // ── Helpers ──

  private async issueTokens(
    userId: string,
    email: string,
    role: UserRole,
    meta: SessionMeta = {},
  ): Promise<TokenPair> {
    const payload = { sub: userId, email, role };

    const accessToken = this.jwt.sign(payload);
    const refreshToken = uuid();
    const refreshDays = parseInt(this.config.get('JWT_REFRESH_EXPIRES_IN', '7'), 10) || 7;

    await this.prisma.refreshToken.create({
      data: {
        // Only the hash is stored; the token itself goes to the client and
        // nowhere else.
        tokenHash: hashToken(refreshToken),
        userId,
        expiresAt: new Date(Date.now() + refreshDays * 24 * 60 * 60 * 1000),
      },
    });

    /**
     * Stamp the session that was just created.
     *
     * A second write rather than fields on the `create` above, because this is
     * the one path every sign-in and every rotation goes through, and `touch`
     * already swallows its own failures — recording who is signed in must never
     * be able to fail signing in.
     */
    await this.sessions.touch(hashToken(refreshToken), meta).catch((err) => {
      // `touch` already swallows its own failures, but signing in must not
      // depend on that staying true: the guarantee belongs where it matters.
      this.log.warn(
        `Could not stamp the new session: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: 900, // 15 min in seconds
    };
  }

  /**
   * A handle nobody else has.
   *
   * This appended `Math.random() * 999` and hoped. Handles are unique, so a
   * collision is a P2002 out of `user.create` — surfaced to the person signing
   * up as a bare "That already exists", which reads as "your email is taken"
   * and has no fix they can perform. With 999 slots per first name it is the
   * birthday problem: past about forty Priyas a collision is more likely than
   * not, and it was reliably reproducible by running the verification scripts
   * twice.
   *
   * Checked against the database rather than guessed, widening the space each
   * time, so an unlucky draw costs a query instead of a failed signup.
   */
  private async generateHandle(name: string, email: string): Promise<string> {
    /**
     * The email fallback only fired when the name was *empty*, so a name made
     * entirely of punctuation — "···" — passed the check, cleaned down to an
     * empty string, and everyone got `user<n>`. The email is a better handle
     * than that and the signature always intended it to be used.
     */
    const clean = (candidate: string) => candidate.toLowerCase().replace(/[^a-z0-9_]/g, '');
    const base =
      clean(name.trim().split(/\s+/)[0] ?? '') || clean(email.split('@')[0] ?? '') || 'user';

    for (const ceiling of [1_000, 100_000, 10_000_000]) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = `${base}${Math.floor(Math.random() * ceiling)}`;
        const taken = await this.prisma.user.findUnique({
          where: { handle: candidate },
          select: { id: true },
        });
        if (!taken) return candidate;
      }
    }

    // Fifteen collisions in a row is not luck; stop guessing.
    return `${base}${Date.now().toString(36)}`;
  }
}
