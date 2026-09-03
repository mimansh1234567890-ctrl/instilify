import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy, StrategyOptionsWithoutRequest } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../common/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private prisma: PrismaService,
  ) {
    const opts: StrategyOptionsWithoutRequest = {
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET')!,
    };
    super(opts);
  }

  /**
   * The role comes from the database, not from the token.
   *
   * It used to be read straight off the JWT claim, which meant a role survived
   * being changed until the token expired. Demoting a staff account left it
   * with staff powers for the rest of the access token's life — and staff
   * decide disputes, which is to say where escrowed money goes. Deleting an
   * account did not end its session either.
   *
   * The cost is one indexed primary-key lookup per authenticated request,
   * which is the price of being able to revoke anything at all.
   */
  async validate(payload: { sub: string; email: string; role: string }) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, orgId: true, deletedAt: true, suspendedAt: true },
    });
    /**
     * Suspension is enforced here, beside deletion, for the same reason the
     * role is read here: this runs on every request, so suspending an account
     * stops it now rather than whenever its access token happens to expire.
     *
     * The refusal is the same `UnauthorizedException` a deleted or unknown
     * account gets. Telling a suspended caller that they are specifically
     * suspended, on every endpoint, hands them a probe.
     */
    if (!user || user.deletedAt || user.suspendedAt) throw new UnauthorizedException();

    /**
     * `orgId` rides along for the same reason as the role: it decides what an
     * agency member can see, and reading it per request means removing somebody
     * from an organisation takes effect immediately rather than whenever their
     * access token happens to expire.
     */
    return { id: user.id, email: user.email, role: user.role, orgId: user.orgId };
  }
}
