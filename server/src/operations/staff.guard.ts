import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';

export const STAFF_LEVEL = 'staffLevel';

/**
 * How much authority an operations action needs.
 *
 * `READ` is looking. `OPERATOR` acts on the platform's own machinery — retrying
 * a dead job, re-driving a webhook — where the worst case is work happening
 * twice and every one of those paths is idempotent. `SUPER_ADMIN` is for
 * anything that touches a person's account or money.
 */
export type StaffLevel = 'READ' | 'OPERATOR' | 'SUPER_ADMIN';

export const Staff = (level: StaffLevel) => SetMetadata(STAFF_LEVEL, level);

/**
 * Staff only, and explicitly so.
 *
 * `RolesGuard` waves ADMIN and SUPER_ADMIN through every `@Roles` check, which
 * is right for the two sides of the marketplace — staff should not be locked
 * out of a brand route. But it means `@Roles(ADMIN)` reads as "admins and also
 * everyone who passed some other check", which is not a guard at all. This one
 * requires the role rather than accepting it, so an operations route cannot be
 * reached by a creator or a brand under any circumstances.
 */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const level = this.reflector.getAllAndOverride<StaffLevel | undefined>(STAFF_LEVEL, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!level) return true;

    const { user } = context.switchToHttp().getRequest();
    const role = user?.role as UserRole | undefined;

    const isStaff = role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN;
    if (!isStaff) {
      // Deliberately vague. Someone probing for an admin surface learns nothing
      // from the response about whether one exists.
      throw new ForbiddenException('Not available');
    }
    if (level === 'SUPER_ADMIN' && role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('This action needs a super-admin');
    }
    return true;
  }
}
