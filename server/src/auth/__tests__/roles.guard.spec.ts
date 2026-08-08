import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';

import { RolesGuard } from '../roles.guard';

/** Minimal ExecutionContext stand-in — the guard only reads req.user. */
function contextFor(role?: string) {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user: role ? { id: 'u1', role } : undefined }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as never;
}

function guardRequiring(required: UserRole[] | undefined) {
  const reflector = { getAllAndOverride: () => required } as unknown as Reflector;
  return new RolesGuard(reflector);
}

describe('RolesGuard', () => {
  it('allows any authenticated user when no @Roles is set', () => {
    expect(guardRequiring(undefined).canActivate(contextFor('CREATOR'))).toBe(true);
    expect(guardRequiring([]).canActivate(contextFor('CREATOR'))).toBe(true);
  });

  it('lets the required role through', () => {
    expect(guardRequiring([UserRole.BRAND]).canActivate(contextFor('BRAND'))).toBe(true);
  });

  it('blocks the other side of the marketplace', () => {
    // A creator must not be able to create or fund campaigns.
    expect(() => guardRequiring([UserRole.BRAND]).canActivate(contextFor('CREATOR'))).toThrow(
      ForbiddenException
    );
    // And a brand must not be able to apply to one.
    expect(() => guardRequiring([UserRole.CREATOR]).canActivate(contextFor('BRAND'))).toThrow(
      ForbiddenException
    );
  });

  it('names the required role in the error, so the client can explain it', () => {
    expect(() => guardRequiring([UserRole.BRAND]).canActivate(contextFor('CREATOR'))).toThrow(
      /brand/i
    );
  });

  it('lets admins through any check', () => {
    expect(guardRequiring([UserRole.BRAND]).canActivate(contextFor('ADMIN'))).toBe(true);
    expect(guardRequiring([UserRole.CREATOR]).canActivate(contextFor('SUPER_ADMIN'))).toBe(true);
  });

  it('rejects a session with no role rather than defaulting to allow', () => {
    expect(() => guardRequiring([UserRole.BRAND]).canActivate(contextFor(undefined))).toThrow(
      ForbiddenException
    );
  });
});
