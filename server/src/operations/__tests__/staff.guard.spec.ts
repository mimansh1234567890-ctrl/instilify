import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { StaffGuard, type StaffLevel } from '../staff.guard';

/**
 * The guard that has to be right.
 *
 * `RolesGuard` waves ADMIN and SUPER_ADMIN through every `@Roles` check — which
 * is correct for the two sides of the marketplace, but means `@Roles(ADMIN)`
 * reads as "admins, and also anyone who passed some other check". That is not a
 * guard. Operations needs the role *required*, not accepted.
 */
function contextFor(role?: UserRole) {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user: role ? { id: 'u-1', role } : {} }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as never;
}

function guardFor(level: StaffLevel | undefined) {
  const reflector = { getAllAndOverride: () => level } as never;
  return new StaffGuard(reflector);
}

describe('StaffGuard', () => {
  it('lets an admin read', () => {
    expect(guardFor('READ').canActivate(contextFor(UserRole.ADMIN))).toBe(true);
  });

  it('lets a super-admin read', () => {
    expect(guardFor('READ').canActivate(contextFor(UserRole.SUPER_ADMIN))).toBe(true);
  });

  it('refuses a brand', () => {
    expect(() => guardFor('READ').canActivate(contextFor(UserRole.BRAND))).toThrow(ForbiddenException);
  });

  it('refuses a creator', () => {
    expect(() => guardFor('READ').canActivate(contextFor(UserRole.CREATOR))).toThrow(ForbiddenException);
  });

  it('refuses an agency', () => {
    expect(() => guardFor('READ').canActivate(contextFor(UserRole.AGENCY))).toThrow(ForbiddenException);
  });

  it('refuses a session with no role at all', () => {
    expect(() => guardFor('READ').canActivate(contextFor(undefined))).toThrow(ForbiddenException);
  });

  it('tells an outsider nothing about what they found', () => {
    // Someone probing for an admin surface should not learn one exists.
    try {
      guardFor('READ').canActivate(contextFor(UserRole.CREATOR));
      throw new Error('should have refused');
    } catch (err) {
      expect((err as Error).message).toBe('Not available');
    }
  });

  it('lets an admin operate', () => {
    expect(guardFor('OPERATOR').canActivate(contextFor(UserRole.ADMIN))).toBe(true);
  });

  it('does not let an admin do super-admin work', () => {
    // Replaying a stored event applies a provider message without a signature.
    // Safe, and not something every admin login should reach.
    expect(() => guardFor('SUPER_ADMIN').canActivate(contextFor(UserRole.ADMIN))).toThrow(
      /super-admin/i,
    );
  });

  it('lets a super-admin do it', () => {
    expect(guardFor('SUPER_ADMIN').canActivate(contextFor(UserRole.SUPER_ADMIN))).toBe(true);
  });

  it('refuses an unmarked route rather than waving it through', () => {
    /*
      This asserted `true` — that a route behind StaffGuard with no @Staff()
      was open to anybody signed in. That was not a hypothetical default: it
      was live on GET /ops/switches and POST /ops/switches/:key, so any
      creator or brand could stop escrow funding, stop payouts or stop
      sign-ups for the whole platform. Three new /ops/config routes had just
      inherited it.

      A guard whose default is "allow" protects only what somebody remembered
      to annotate. Defaulting to SUPER_ADMIN means a forgotten decorator locks
      a route — the failure that gets noticed, instead of the one that never is.
    */
    expect(() => guardFor(undefined).canActivate(contextFor(UserRole.CREATOR))).toThrow();
    expect(() => guardFor(undefined).canActivate(contextFor(UserRole.ADMIN))).toThrow();
    expect(guardFor(undefined).canActivate(contextFor(UserRole.SUPER_ADMIN))).toBe(true);
  });
});
