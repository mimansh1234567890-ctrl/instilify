import {
  Body, Controller, Delete, Get, Param, Post, HttpCode, HttpStatus, Req, UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import {
  IsEmail, IsEnum, IsIn, IsNotEmpty, IsObject, IsOptional, IsString, Matches, MinLength, Length,
} from 'class-validator';
import { UserRole } from '@prisma/client';
import { AuthService } from './auth.service';
import { SessionsService } from './sessions.service';
import { MagicLinkService } from './magic-link.service';
import { PasskeyService } from './passkey.service';
import { StepUpAction, StepUpService } from './step-up.service';
import { TwoFactorService } from './two-factor.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { REGISTERABLE_ROLES } from './registerable-roles';
import { createHash } from 'crypto';

/** Same derivation the auth service stores; the raw token never persists. */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

class RegisterDto {
  @IsString() @IsNotEmpty() name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(8) password: string;
  // Not @IsEnum(UserRole): that accepts ADMIN, which the guard waves past
  // every check in the application.
  @IsIn(REGISTERABLE_ROLES) role: UserRole;
}

class LoginDto {
  @IsEmail() email: string;
  @IsString() password: string;
}

class GoogleAuthDto {
  @IsString() @IsNotEmpty() idToken: string;
  /**
   * Which side of the marketplace this is, for a *new* account.
   *
   * Ignored when the account already exists — signing in must never change
   * your own role. Without it every Google signup became a creator, so a brand
   * using the Google button landed in an account that cannot run a campaign.
   */
  /**
   * Only marketplace roles may be chosen at sign-up. The service narrows this
   * too, but the DTO is the first gate and should not be wider.
   */
  @IsOptional() @IsIn(REGISTERABLE_ROLES) role?: UserRole;
}

class ChangePasswordDto {
  @IsString() @IsNotEmpty() currentPassword: string;
  @IsString() @MinLength(8) newPassword: string;
}

/** A six-digit authenticator code. */
class TwoFactorCodeDto {
  @IsString() @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code from your authenticator app' })
  code: string;
}

/**
 * Finishing a sign-in that is waiting on a second factor. Either an
 * authenticator code or a recovery code; the service refuses when neither is
 * present rather than defaulting to one.
 */
class CompleteTwoFactorDto {
  @IsString() @IsNotEmpty() pendingToken: string;
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() recoveryCode?: string;
}

/**
 * Keeping the current device signed in requires proving which one it is, and
 * the refresh token is the only thing that identifies it. Optional: without it
 * every session is revoked, which is the safer default for "sign out
 * everywhere".
 */
/**
 * Re-authenticating for one specific action.
 *
 * The action is required and checked against the server-side enum: a proof is
 * only ever good for the thing the user was actually asked about.
 */
class StepUpDto {
  @IsEnum(StepUpAction) action: StepUpAction;
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() recoveryCode?: string;
  @IsOptional() @IsString() password?: string;
}

/** Disabling the second factor requires a fresh proof, not just a session. */
class DisableTwoFactorDto {
  @IsString() @IsNotEmpty() stepUpToken: string;
}

/**
 * New recovery codes are a fresh set of standing bypass credentials, so
 * minting them needs the same proof that removing the factor does.
 */
class RegenerateRecoveryCodesDto {
  @IsString() @IsNotEmpty() stepUpToken: string;
}

class RevokeOthersDto {
  @IsOptional() @IsString() refreshToken?: string;
}

class RefreshDto {
  @IsString() @IsNotEmpty() refreshToken: string;
}

class ForgotPasswordDto {
  @IsEmail() email: string;
}

class VerifyOtpDto {
  @IsEmail() email: string;
  @IsString() @Length(6, 6) otp: string;
}

class ResetPasswordDto {
  @IsEmail() email: string;
  @IsString() @Length(6, 6) otp: string;
  @IsString() @MinLength(8) newPassword: string;
}

/**
 * These five bodies were typed as inline interfaces, and an interface has no
 * runtime metatype — so Nest's global `ValidationPipe` skipped the parameter
 * entirely and every one of them was reachable with any JSON at all.
 * `{"email":{}}` reached `email.trim()` and returned an unauthenticated 500.
 * Every other body in this file already used a DTO class.
 */
class StepUpProofDto {
  @IsString()
  @IsNotEmpty()
  stepUpToken!: string;
}

class MagicLinkRequestDto {
  @IsEmail()
  email!: string;
}

class MagicLinkConsumeDto {
  @IsString()
  @IsNotEmpty()
  @Length(10, 200)
  token!: string;
}

class PasskeyRegisterDto {
  @IsObject()
  response!: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @Length(1, 60)
  deviceName?: string;
}

class PasskeyLoginDto {
  @IsEmail()
  email!: string;

  @IsObject()
  response!: Record<string, unknown>;
}

/**
 * What the request can say about the device signing in.
 *
 * Same derivation as the audit context elsewhere: `x-forwarded-for`'s first
 * entry is the client when a proxy is in front, and `req.ip` is right when one
 * is not. No device name is guessed from the user agent — a wrong one gets the
 * wrong session revoked.
 */
function sessionMeta(req: any) {
  return {
    ipAddress: (req.headers?.['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null,
    userAgent: (req.headers?.['user-agent'] as string) ?? null,
  };
}

/**
 * The optional current-session token.
 *
 * An inline type here meant an unbounded string reached `hashToken` on a route
 * any signed-in account can call.
 */
class ListSessionsDto {
  @IsOptional() @IsString() @Length(1, 512) refreshToken?: string;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private twoFactor: TwoFactorService,
    private sessions: SessionsService,
    private stepUp: StepUpService,
    private magic: MagicLinkService,
    private passkeys: PasskeyService,
    private config: ConfigService,
  ) {}

  // ── Passkeys ──

  /**
   * Enrolling needs a session; signing in obviously cannot have one. That is
   * why the two registration routes are guarded and the two sign-in routes are
   * not.
   */
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('passkeys')
  @ApiOperation({ summary: 'Devices enrolled on this account' })
  listPasskeys(@Req() req: any) {
    return this.passkeys.list(req.user.id);
  }

  /**
   * Enrolling needs a fresh proof, exactly as turning two-factor off does.
   *
   * A passkey is a standing bypass credential: once enrolled it signs in on its
   * own, forever. Guarded by the bearer token alone, a stolen fifteen-minute
   * token bought permanent access — enrol your own phone, wait for the token to
   * expire, sign in whenever you like.
   */
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('passkeys/register/start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Begin enrolling a device — requires a step-up proof' })
  async startPasskeyRegistration(@Req() req: any, @Body() dto: StepUpProofDto) {
    await this.stepUp.consume(dto.stepUpToken, req.user.id, StepUpAction.ENROL_PASSKEY);
    return this.passkeys.startRegistration(req.user.id, req.user.email);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('passkeys/register/finish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Finish enrolling a device' })
  finishPasskeyRegistration(@Req() req: any, @Body() body: PasskeyRegisterDto) {
    return this.passkeys.finishRegistration(req.user.id, body?.response, body?.deviceName);
  }

  /**
   * Removal needs the same proof: stripping somebody's devices is how an
   * attacker stops them signing in on the way to replacing them.
   */
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('passkeys/:id/remove')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Forget a device — requires a step-up proof' })
  async removePasskey(@Req() req: any, @Param('id') id: string, @Body() dto: StepUpProofDto) {
    await this.stepUp.consume(dto.stepUpToken, req.user.id, StepUpAction.ENROL_PASSKEY);
    return this.passkeys.remove(req.user.id, id);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('passkeys/login/start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Begin signing in with a passkey' })
  startPasskeyLogin(@Body() body: MagicLinkRequestDto) {
    return this.passkeys.startAuthentication(body?.email ?? '');
  }

  /**
   * A passkey that verified the person is enough on its own; one that did not
   * returns the same pending ticket every other first factor does.
   */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('passkeys/login/finish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Finish signing in with a passkey' })
  async finishPasskeyLogin(@Body() body: PasskeyLoginDto) {
    const result = await this.passkeys.finishAuthentication(body?.email ?? '', body?.response);
    if ('twoFactorRequired' in result) return result;
    return this.authService.sessionFor(result.userId);
  }

  @Post('register')
  @ApiOperation({ summary: 'Register with email/password' })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login with email/password' })
  async login(@Req() req: any, @Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password, sessionMeta(req));
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate with Google OAuth' })
  async google(@Body() dto: GoogleAuthDto) {
    return this.authService.googleAuth(dto.idToken, dto.role);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh access token' })
  async refresh(@Req() req: any, @Body() dto: RefreshDto) {
    return this.authService.refreshTokens(dto.refreshToken, sessionMeta(req));
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logout (invalidate refresh token)' })
  async logout(@Body() dto: RefreshDto) {
    await this.authService.logout(dto.refreshToken);
    return { message: 'Logged out' };
  }

  /*
   * Login is deliberately not throttled here.
   *
   * `auth.service.ts` already caps attempts per account — ten failures inside
   * fifteen minutes locks that account for fifteen, keyed on the email and
   * answering identically so it never announces itself. That is the better
   * control, and an address-wide limit in front of it answers first and hides
   * it: two tests in hostile-auth.e2e-spec.ts that assert the lockout's own
   * behaviour started getting 429 instead of 401.
   *
   * These two have nothing capping them. One mails a code to an address the
   * caller names; the other guesses a six-digit number.
   */
  /**
   * Sign in with a link instead of a password.
   *
   * Answers the same way whether or not the account exists — the service does
   * the deciding, and this message must not give away what it decided.
   */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('magic-link')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Email a one-time sign-in link' })
  async requestMagicLink(@Body() body: MagicLinkRequestDto) {
    await this.magic.request(
      body?.email ?? '',
      this.config.get<string>('APP_LINK_BASE', 'https://instilify.com'),
    );
    return { message: 'If that address has an account, a sign-in link is on its way.' };
  }

  /**
   * Redeem one.
   *
   * A link belonging to an account with two-factor on returns the same pending
   * ticket a password login does — the link is a first factor, not a session.
   */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('magic-link/consume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange a sign-in link for a session' })
  async consumeMagicLink(@Body() body: MagicLinkConsumeDto) {
    const result = await this.magic.consume(body?.token ?? '');
    if ('twoFactorRequired' in result) return result;
    return this.authService.sessionFor(result.userId);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset OTP via email' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.authService.forgotPassword(dto.email);
    return { message: 'Reset code sent to your email' };
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify password reset OTP' })
  async verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyOtp(dto.email, dto.otp);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset password with verified OTP' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.authService.resetPassword(dto.email, dto.otp, dto.newPassword);
    return { message: 'Password reset successfully' };
  }

  /**
   * The only route to a new password was the forgot-password OTP, so someone
   * who knew their password had to pretend they had lost it.
   */
  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change your password while signed in' })
  async changePassword(@Req() req: any, @Body() dto: ChangePasswordDto) {
    await this.authService.changePassword(req.user.id, dto.currentPassword, dto.newPassword);
    // Every other session is signed out, so the caller needs fresh tokens.
    return { message: 'Password changed. You have been signed out everywhere else.' };
  }

  // ── Two-factor authentication ──────────────────────────────────────────
  //
  // Identity always comes from the verified JWT. None of these accept a userId
  // from the caller, because that is the whole of the authorisation check.

  @Post('2fa/enroll')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Begin authenticator setup — does not enable anything yet' })
  async beginTwoFactor(@Req() req: any) {
    // The one response that carries the secret. It is never returned again,
    // and appears in no profile or status payload.
    return this.twoFactor.beginEnrolment(req.user.id, req.user.email);
  }

  @Post('2fa/verify-enrollment')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Prove possession and turn two-factor on' })
  async confirmTwoFactor(@Req() req: any, @Body() dto: TwoFactorCodeDto) {
    // Returns the recovery codes once. Only hashes are stored, so nothing can
    // produce them again — regeneration issues new ones.
    return this.twoFactor.confirmEnrolment(req.user.id, dto.code);
  }

  @Get('2fa')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Whether two-factor is on, carrying no secret material' })
  async twoFactorStatus(@Req() req: any) {
    return this.twoFactor.status(req.user.id);
  }

  /**
   * Completing a sign-in that is waiting on a second factor.
   *
   * Deliberately unauthenticated: the caller has no session yet — that is the
   * point. The pending ticket is the credential, and it is bound to one user
   * and spent on success.
   */
  @Post('2fa/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Finish signing in with an authenticator or recovery code' })
  async completeTwoFactor(@Body() dto: CompleteTwoFactorDto) {
    return this.authService.completeTwoFactor(dto.pendingToken, {
      code: dto.code,
      recoveryCode: dto.recoveryCode,
    });
  }

  // ── Signed-in devices ──────────────────────────────────────────────────
  //
  // A session is a RefreshToken row; there is no separate session store. The
  // caller's own session is recognised by the refresh token it presents, never
  // by an id it chooses, or it could name someone else's as "current".

  @Post('sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Devices currently signed in to your account',
    description:
      'POST rather than GET: the optional refresh token identifies the current session, ' +
      'and credentials must not travel in query strings where they are logged, cached, and leaked via Referer.',
  })
  async listSessions(@Req() req: any, @Body() body: ListSessionsDto) {
    return this.sessions.list(req.user.id, body?.refreshToken ? hashToken(body.refreshToken) : undefined);
  }

  @Post('sessions/:id/revoke')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign one device out' })
  async revokeSession(@Req() req: any, @Param('id') id: string) {
    // Scoped by the authenticated user inside the query: another account's
    // session id is simply not found, which is also what stops the response
    // confirming that it exists.
    await this.sessions.revoke(req.user.id, id);
    return { message: 'That device has been signed out.' };
  }

  @Post('sessions/revoke-others')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign out everywhere except this device' })
  async revokeOtherSessions(@Req() req: any, @Body() dto: RevokeOthersDto) {
    return this.sessions.revokeOthers(
      req.user.id,
      dto.refreshToken ? hashToken(dto.refreshToken) : undefined,
    );
  }

  /**
   * Proves the person at the keyboard is still there, for one action.
   *
   * An access token lives fifteen minutes and cannot be revoked inside that
   * window — fine for reading a campaign, not for moving where money lands.
   */
  @Post('step-up')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Re-authenticate for a specific sensitive action' })
  async requestStepUp(@Req() req: any, @Body() dto: StepUpDto) {
    await this.authService.verifyStepUpFactor(req.user.id, {
      code: dto.code,
      recoveryCode: dto.recoveryCode,
      password: dto.password,
    });
    return this.stepUp.issue(req.user.id, dto.action);
  }

  @Post('2fa/disable')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Turn two-factor off — requires a fresh step-up proof' })
  async disableTwoFactor(@Req() req: any, @Body() dto: DisableTwoFactorDto) {
    // Consumed before the change, so a replayed proof cannot disable twice and
    // a failed consume leaves the factor on.
    await this.stepUp.consume(dto.stepUpToken, req.user.id, StepUpAction.DISABLE_TWO_FACTOR);
    await this.twoFactor.disable(req.user.id);
    return { message: 'Two-factor authentication is off.' };
  }

  /**
   * Issues a new set of recovery codes and voids the old ones.
   *
   * Guarded because recovery codes *are* a second factor: anyone who can mint a
   * set can sign in without the authenticator forever after, so this is exactly
   * as sensitive as turning the factor off.
   *
   * The codes come back once. Only hashes are stored, so there is no path that
   * can produce them again -- calling this again issues a different set and
   * voids this one.
   */
  @Post('2fa/recovery-codes/regenerate')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Replace your recovery codes — shown once, never retrievable' })
  async regenerateRecoveryCodes(@Req() req: any, @Body() dto: RegenerateRecoveryCodesDto) {
    // Consumed before anything is written: a replayed proof must not mint a
    // second set, and a refused one must leave the existing codes working.
    await this.stepUp.consume(
      dto.stepUpToken,
      req.user.id,
      StepUpAction.REGENERATE_RECOVERY_CODES,
    );
    const { recoveryCodes } = await this.twoFactor.regenerateRecoveryCodes(req.user.id);
    return { success: true, recoveryCodes };
  }
}
