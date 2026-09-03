import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { UserRole } from '@prisma/client';

import { isRegisterableRole } from '../registerable-roles';

const SRC = join(__dirname, '..', '..');

/**
 * AGENCY grants nothing, and that is on purpose.
 *
 * ── What this is protecting ────────────────────────────────────────────
 *
 * Ten routes used to read `@Roles(UserRole.BRAND, UserRole.AGENCY)` — team
 * management, organisations, product seeding and every brand-side affiliate
 * route. The reasoning behind the first ones was that a brand with two people
 * is the same shape as a small agency; the later ones were copied from those
 * without the question being asked again.
 *
 * It describes the wrong business. An agency represents *creators*: its
 * counterparty is the creator, its revenue is a share of what the creator
 * earns, and its loyalty is to the creator rather than the brand. Handing it a
 * brand's authority makes it the payer in a deal it is supposed to be paid
 * from.
 *
 * `Representation` in the schema already models the real relationship —
 * principal, agent, individually scoped powers, the principal's recorded
 * consent, a term, and a revocation. Nothing wires it up yet, and that is the
 * work to do when agencies are built.
 *
 * ── Why a test rather than a comment ──────────────────────────────────
 *
 * Removing the grants changed nobody's access, because nobody can hold the
 * role: `REGISTERABLE_ROLES` omits AGENCY and no endpoint writes `User.role`
 * after sign-up. That is exactly what makes the mistake easy to make again —
 * adding AGENCY to a decorator has no visible effect today, so nothing pushes
 * back. The cost only arrives later, all at once: the day the role becomes
 * registerable, every route listing it silently hands agencies powers nobody
 * decided to give them.
 *
 * If a route here genuinely should serve agencies, this test is the place to
 * say so — and saying so means designing the representation relationship, not
 * deleting an assertion.
 */
describe('AGENCY is not a brand', () => {
  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : walk(full);
      return entry.name.endsWith('.ts') ? [full] : [];
    });
  }

  /**
   * Comments removed before anything is matched.
   *
   * The first version of this did not, and reported two failures on its first
   * run — both of them the sentences above a decorator explaining why AGENCY
   * had been taken *out* of it. A guard that fails on its own documentation
   * teaches people to delete the documentation.
   *
   * It also means a commented-out `@Roles` is not a grant, which is right: code
   * that does not run cannot let anybody in.
   */
  const withoutComments = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[^\n'"`]*\/\/.*$/gm, '');

  /** Every `@Roles(...)` in the server, with the file it sits in. */
  const grants = walk(SRC)
    .filter((f) => !f.endsWith('.spec.ts'))
    .flatMap((file) => {
      const src = withoutComments(readFileSync(file, 'utf8'));
      return [...src.matchAll(/@Roles\(([^)]*)\)/g)].map((m) => ({
        roles: m[1],
        file: file.slice(SRC.length + 1),
      }));
    });

  it('finds the role decorators at all', () => {
    // Without this, a walk that returned nothing would make the assertion
    // below pass by having no grants to object to — the shape of green that
    // this codebase has already been bitten by twice.
    expect(grants.length).toBeGreaterThan(20);
  });

  it('has no route that grants AGENCY', () => {
    const granting = grants
      .filter((g) => g.roles.includes('AGENCY'))
      .map((g) => `${g.file}: @Roles(${g.roles})`);

    expect(granting).toEqual([]);
  });

  it('still refuses AGENCY at sign-up, so the role stays unreachable', () => {
    // The two facts hold each other up. A registerable role that no decorator
    // grants is merely useless; an unregisterable role that decorators grant is
    // a trap waiting for the first fact to change. This fails if someone makes
    // AGENCY registerable without revisiting the grants above.
    expect(isRegisterableRole(UserRole.AGENCY)).toBe(false);
  });
});
