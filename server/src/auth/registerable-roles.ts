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
 * is unfinished. The server half now exists — organisations can be created,
 * members invited and ranked, and every org-scoped read is wired to it — but a
 * BRAND account reaches all of that already, so the role adds nothing a team
 * cannot do today.
 *
 * What is still missing is the app: there is no agency onboarding and no screen
 * anywhere that behaves differently for the role. Someone signing up as an
 * agency would land in the brand product with a label nothing reads. Allowing a
 * role the application cannot serve is a worse first impression than not
 * offering it.
 *
 * Put it back when the app has somewhere for an agency to land.
 */
export const REGISTERABLE_ROLES: UserRole[] = [UserRole.CREATOR, UserRole.BRAND];

export function isRegisterableRole(role: UserRole): boolean {
  return REGISTERABLE_ROLES.includes(role);
}
