import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';

import { ROLES_KEY } from './roles.decorator';

/**
 * Enforces @Roles(). Runs after JwtAuthGuard, so `req.user` is populated
 * from the token payload by then.
 *
 * ADMIN and SUPER_ADMIN pass every check — they exist to support the two
 * sides, not to be locked out of them.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // No @Roles on the route means any authenticated user may call it.
    if (!required || required.length === 0) return true;

    const { user } = context.switchToHttp().getRequest();
    const role = user?.role as UserRole | undefined;

    if (!role) {
      throw new ForbiddenException('No role on this session');
    }
    if (role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN) {
      return true;
    }
    if (!required.includes(role)) {
      const wanted = required.join(' or ').toLowerCase();
      throw new ForbiddenException(`This action is for ${wanted} accounts`);
    }
    return true;
  }
}
