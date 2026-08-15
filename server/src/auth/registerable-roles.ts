import { UserRole } from '@prisma/client';

/**
 * The roles somebody may claim for themselves at sign-up.
 *
 * ADMIN and SUPER_ADMIN are deliberately absent. `RolesGuard` waves those two
 * past every check in the application, and staff decide disputes — which is to
 * say they decide where escrowed money goes. A role that grants that cannot be
 * something a stranger picks in a request body; it has to be granted by
 * someone who already has it.
 */
/**
 * AGENCY is absent for a different reason than ADMIN: it is not dangerous, it
 * is unbuilt. `Organization` and `OrgMember` have no code behind them, there is
 * no agency UI, and the app's profile-completeness check returns true for the
 * role unconditionally — so an agency signup skipped onboarding and landed in a
 * product with nothing in it for them. Allowing a role the application cannot
 * serve is a worse first impression than not offering it.
 *
 * Put it back when agency exists.
 */
export const REGISTERABLE_ROLES: UserRole[] = [UserRole.CREATOR, UserRole.BRAND];

export function isRegisterableRole(role: UserRole): boolean {
  return REGISTERABLE_ROLES.includes(role);
}
