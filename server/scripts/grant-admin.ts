/**
 * Grants or revokes a staff role.
 *
 * Deliberately a script and not an HTTP endpoint. Staff decide disputes, which
 * is to say they decide where escrowed money goes, so becoming staff requires
 * access to the server and the database — not a request. There is no
 * self-service path and there should not be one: `REGISTERABLE_ROLES` excludes
 * ADMIN precisely so nobody can hand it to themselves.
 *
 * Every grant is written to the audit log with the actor recorded as the
 * script and the reason required, because "who made this person staff, and
 * why" is exactly the question an incident review asks.
 *
 *   npx ts-node scripts/grant-admin.ts <email> --reason "on-call rotation"
 *   npx ts-node scripts/grant-admin.ts <email> --revoke --reason "left the team"
 *   npx ts-node scripts/grant-admin.ts <email> --super --reason "founder"
 */
import { PrismaClient, UserRole } from '@prisma/client';

const prisma = new PrismaClient();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}
const has = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  const email = process.argv[2];
  const reason = arg('reason');
  const revoke = has('revoke');
  const superAdmin = has('super');

  if (!email || email.startsWith('--')) {
    throw new Error('Usage: grant-admin.ts <email> --reason "why" [--revoke] [--super]');
  }
  // A grant with no stated reason is the one an audit cannot explain later.
  if (!reason?.trim()) {
    throw new Error('--reason is required: this is written to the audit log');
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, role: true, deletedAt: true },
  });
  if (!user) throw new Error(`No account with email ${email}`);
  if (user.deletedAt) throw new Error(`${email} is a deleted account`);

  const nextRole = revoke ? UserRole.CREATOR : superAdmin ? UserRole.SUPER_ADMIN : UserRole.ADMIN;
  if (user.role === nextRole) {
    console.log(`${email} is already ${nextRole}. Nothing to do.`);
    return;
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { role: nextRole } }),
    prisma.auditLog.create({
      data: {
        userId: user.id,
        action: revoke ? 'user.staff_revoked' : 'user.staff_granted',
        resourceType: 'user',
        resourceId: user.id,
        changes: { before: { role: user.role }, after: { role: nextRole } },
        metadata: {
          reason: reason.trim(),
          grantedBy: `cli:${process.env.USER ?? 'unknown'}`,
          host: process.env.HOSTNAME ?? 'unknown',
        },
      },
    }),
    // A role change must not leave old sessions holding the old role. The JWT
    // strategy reads the role from the database on every request, so this is
    // belt-and-braces — but a revoked admin should not keep a live session.
    prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  console.log(`${user.role} → ${nextRole} for ${email}`);
  console.log(`Reason recorded: ${reason.trim()}`);
  console.log('Their existing sessions were revoked; they must sign in again.');
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
