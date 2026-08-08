import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@prisma/client';

export const ROLES_KEY = 'roles';

/**
 * Restricts a route to specific roles.
 *
 * Instilify is two-sided: brands fund and run campaigns, creators apply to
 * them. Until this existed, every authenticated user could call every
 * endpoint — a creator could create a campaign and become its "brand".
 *
 * Use with RolesGuard, which is registered alongside JwtAuthGuard:
 *   @UseGuards(JwtAuthGuard, RolesGuard)
 *   @Roles(UserRole.BRAND)
 */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
