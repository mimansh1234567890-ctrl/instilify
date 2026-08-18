import { Body, Controller, Get, Post, HttpCode, HttpStatus, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { IsEmail, IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MinLength, Length } from 'class-validator';
import { UserRole } from '@prisma/client';
import { AuthService } from './auth.service';
import { TwoFactorService } from './two-factor.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { REGISTERABLE_ROLES } from './registerable-roles';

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
  @IsOptional() @IsEnum(UserRole) role?: UserRole;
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

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private twoFactor: TwoFactorService,
  ) {}

  @Post('register')
  @ApiOperation({ summary: 'Register with email/password' })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login with email/password' })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password);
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
  async refresh(@Body() dto: RefreshDto) {
    return this.authService.refreshTokens(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logout (invalidate refresh token)' })
  async logout(@Body() dto: RefreshDto) {
    await this.authService.logout(dto.refreshToken);
    return { message: 'Logged out' };
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset OTP via email' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.authService.forgotPassword(dto.email);
    return { message: 'Reset code sent to your email' };
  }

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
}
