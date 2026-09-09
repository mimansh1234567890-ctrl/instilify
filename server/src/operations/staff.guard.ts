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
    /**
     * No `@Staff()` on the route means the STRICTEST reading, not the loosest.
     *
     * This used to `return true`, which made the guard fail open: a route
     * placed behind `StaffGuard` but without a level was reachable by any
     * signed-in creator or brand. That is not a hypothetical — it was live on
     * `GET /ops/switches` and `POST /ops/switches/:key`, so **any authenticated
     * user could stop escrow funding, stop payouts or stop sign-ups** for the
     * whole platform. Three new `/ops/config` routes had just inherited the
     * same hole.
     *
     * A guard whose default is "allow" is a guard that protects only what
     * somebody remembered to annotate. Defaulting to SUPER_ADMIN means a
     * forgotten decorator locks a route rather than opening it — the failure
     * that gets noticed immediately instead of never.
     */
    const required: StaffLevel = level ?? 'SUPER_ADMIN';

    const { user } = context.switchToHttp().getRequest();
    const role = user?.role as UserRole | undefined;

    const isStaff = role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN;
    if (!isStaff) {
      // Deliberately vague. Someone probing for an admin surface learns nothing
      // from the response about whether one exists.
      throw new ForbiddenException('Not available');
    }
    if (required === 'SUPER_ADMIN' && role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('This action needs a super-admin');
    }
    return true;
  }
}
