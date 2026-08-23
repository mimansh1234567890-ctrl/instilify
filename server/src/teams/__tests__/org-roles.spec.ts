import { ForbiddenException } from '@nestjs/common';

import { assertMayGrant, assertOutranks, canManageMembers, ORG_ROLES, rankOf } from '../org-roles';

describe('organisation roles', () => {
  it('orders them from least to most authority', () => {
    expect([...ORG_ROLES]).toEqual(['viewer', 'member', 'manager', 'admin', 'owner']);
    expect(rankOf('owner')).toBeGreaterThan(rankOf('admin'));
    expect(rankOf('admin')).toBeGreaterThan(rankOf('manager'));
  });

  /**
   * The edge worth stating outright: `OrgMember.role` is a plain string, so a
   * value can arrive from an older version, a seed script or a hand-edited row.
   * Anything unrecognised has to rank lowest — a typo that ranked highest would
   * be a way to mint an owner.
   */
  it('ranks an unrecognised role lowest, never highest', () => {
    expect(rankOf('superuser')).toBe(0);
    expect(rankOf('')).toBe(0);
    expect(canManageMembers('superuser')).toBe(false);
    expect(() => assertMayGrant('superuser', 'viewer')).toThrow(ForbiddenException);
  });

  it('lets only admins and owners manage members', () => {
    expect(canManageMembers('viewer')).toBe(false);
    expect(canManageMembers('member')).toBe(false);
    expect(canManageMembers('manager')).toBe(false);
    expect(canManageMembers('admin')).toBe(true);
    expect(canManageMembers('owner')).toBe(true);
  });

  describe('acting on another member', () => {
    it('requires strictly outranking them', () => {
      expect(() => assertOutranks('owner', 'admin', 'remove')).not.toThrow();
      expect(() => assertOutranks('admin', 'manager', 'remove')).not.toThrow();
      // Equal rank is a race with no correct winner.
      expect(() => assertOutranks('admin', 'admin', 'remove')).toThrow(ForbiddenException);
      expect(() => assertOutranks('admin', 'owner', 'remove')).toThrow(ForbiddenException);
    });

    it('refuses anyone below admin outright', () => {
      expect(() => assertOutranks('manager', 'viewer', 'remove')).toThrow(ForbiddenException);
      expect(() => assertOutranks('viewer', 'viewer', 'remove')).toThrow(ForbiddenException);
    });
  });

  describe('granting a role', () => {
    it('allows granting at or below your own', () => {
      expect(() => assertMayGrant('owner', 'owner')).not.toThrow();
      expect(() => assertMayGrant('admin', 'admin')).not.toThrow();
      expect(() => assertMayGrant('admin', 'viewer')).not.toThrow();
    });

    /** Otherwise an admin mints an owner and has promoted themselves by proxy. */
    it('refuses granting above your own', () => {
      expect(() => assertMayGrant('admin', 'owner')).toThrow(ForbiddenException);
    });

    it('refuses anyone who cannot manage members at all', () => {
      expect(() => assertMayGrant('manager', 'viewer')).toThrow(ForbiddenException);
    });
  });
});
