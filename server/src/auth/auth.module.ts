import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { MagicLinkService } from './magic-link.service';
import { PasskeyService } from './passkey.service';
import { EmailService } from './email.service';
import { JwtStrategy } from './jwt.strategy';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PendingAuthService } from './pending-auth.service';
import { SessionsService } from './sessions.service';
import { StepUpService } from './step-up.service';
import { TwoFactorService } from './two-factor.service';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get('JWT_SECRET'),
        signOptions: { expiresIn: config.get('JWT_EXPIRES_IN', '15m') },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, EmailService, JwtStrategy, JwtAuthGuard, TwoFactorService, PendingAuthService, SessionsService, StepUpService, MagicLinkService, PasskeyService],
  // MagicLinkService is exported because the scheduler purges expired links
  // nightly; without it `TaskHandlersService` cannot be constructed at all.
  exports: [AuthService, EmailService, JwtAuthGuard, TwoFactorService, StepUpService, MagicLinkService],
})
export class AuthModule {}
