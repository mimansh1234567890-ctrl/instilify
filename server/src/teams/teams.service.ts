import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { emailMatches } from '../common/email';
import { PrismaService } from '../common/prisma.service';
import { SubscriptionsService } from '../account/subscriptions.service';
import { assertMayGrant, assertOutranks } from './org-roles';

@Injectable()
export class TeamsService {
  constructor(
    private prisma: PrismaService,
    private subscriptions: SubscriptionsService,
  ) {}

  /**
   * The acting member's own row, which is where their authority comes from.
   *
   * Read every time rather than trusted from the request: `orgId` on the token
   * says which organisation somebody belongs to, never what they may do inside
   * it. A caller who has been demoted between requests must be treated as
   * demoted.
   */
  private async actor(orgId: string, userId: string) {
    const member = await this.prisma.orgMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
      select: { id: true, role: true },
    });
    if (!member) throw new ForbiddenException('You are not a member of this organisation');
    return member;
  }

  async listMembers(orgId: string) {
    return this.prisma.orgMember.findMany({
      where: { orgId },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
      orderBy: { joinedAt: 'asc' },
    });
  }

  async getMember(orgId: string, memberId: string) {
    const member = await this.prisma.orgMember.findUnique({
      where: { id: memberId },
      include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
    });
    if (!member || member.orgId !== orgId) throw new NotFoundException('Member not found');
    return member;
  }

  async inviteMember(orgId: string, email: string, role: string, inviterId: string) {
    const actor = await this.actor(orgId, inviterId);
    assertMayGrant(actor.role, role);

    /*
     * Matched however it was typed.
     *
     * `@IsEmail()` validates an address and does not change it, and addresses
     * are stored lowercased — so looking one up as typed missed the row and
     * answered "User must have an account" about somebody who has one.
     */
    const user = await this.prisma.user.findFirst({
      where: { email: emailMatches(email) },
      select: { id: true, orgId: true, deletedAt: true },
    });
    if (!user || user.deletedAt) {
      throw new BadRequestException('User must have an account before being invited to a team');
    }

    const existing = await this.prisma.orgMember.findUnique({
      where: { orgId_userId: { orgId, userId: user.id } },
    });
    if (existing) throw new BadRequestException('User is already a team member');

    /**
     * The plan's seat limit, enforced where somebody is actually added.
     *
     * `PLANS[*].seats` existed and was checked only inside `grant()` — that is,
     * only when DOWNGRADING, which is the one direction it cannot help. An
     * organisation on the free plan could invite forty people.
     */
    const seats = await this.subscriptions.canAddMember(orgId);
    if (!seats.allowed) throw new BadRequestException(seats.reason);
    const seatsLimit = (await this.subscriptions.current(orgId)).seatsLimit;

    /**
     * Somebody already in another organisation is refused rather than moved.
     *
     * `User.orgId` is what scopes their campaigns, CRM contacts and deals, so
     * reassigning it here would silently hand one agency's pipeline to another.
     * Leaving the first organisation is a decision for them to make.
     */
    if (user.orgId && user.orgId !== orgId) {
      throw new BadRequestException('This person already belongs to another organisation');
    }

    /**
     * The membership row and the pointer are written together.
     *
     * `OrgMember` records that they belong; `User.orgId` is what every
     * org-scoped read actually uses. Creating one without the other produces a
     * member who appears in the team list and cannot see anything.
     */
    return this.prisma.$transaction(async (tx) => {
      /**
       * The seat is counted again here, under a lock on the organisation.
       *
       * `canAddMember` above reads `seatsUsed` and compares it to the plan, and
       * that answer is stale the moment it is given. Two invitations to the
       * last seat both read the same count, both pass, and both create a
       * member — an organisation ends up with one more seat than it pays for,
       * and nothing afterwards notices, because every later read simply
       * reports the larger number as the truth.
       *
       * `FOR UPDATE` on the organisation row is what serialises them: the
       * second invitation waits for the first to commit and then counts a
       * membership that now exists. Same shape as `postIfSufficient` in the
       * ledger, which locks the account before it sums the entries for exactly
       * this reason.
       *
       * The check above is kept rather than replaced: it produces the specific,
       * plan-aware message a person reads, and this one only has to be right.
       */
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${orgId} FOR UPDATE`;

      const used = await tx.orgMember.count({ where: { orgId } });
      if (used >= seatsLimit) {
        throw new BadRequestException(seats.reason ?? 'All of this plan’s seats are taken.');
      }

      const member = await tx.orgMember.create({
        data: { orgId, userId: user.id, role, invitedBy: inviterId },
        include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
      });
      await tx.user.update({ where: { id: user.id }, data: { orgId } });

      return member;
    });
  }

  async updateRole(orgId: string, memberId: string, role: string, actorId: string) {
    const member = await this.prisma.orgMember.findUnique({ where: { id: memberId } });
    if (!member || member.orgId !== orgId) throw new NotFoundException('Member not found');

    const actor = await this.actor(orgId, actorId);
    assertOutranks(actor.role, member.role, 'change the role of');
    assertMayGrant(actor.role, role);

    if (member.role === 'owner' && role !== 'owner') {
      const owners = await this.prisma.orgMember.count({ where: { orgId, role: 'owner' } });
      if (owners <= 1) throw new BadRequestException('Cannot demote the last owner');
    }

    return this.prisma.orgMember.update({
      where: { id: memberId },
      data: { role },
    });
  }

  async removeMember(orgId: string, memberId: string, actorId: string) {
    const member = await this.prisma.orgMember.findUnique({ where: { id: memberId } });
    if (!member || member.orgId !== orgId) throw new NotFoundException('Member not found');

    // Leaving is not the same as removing somebody, and does not need rank:
    // nobody should need permission to stop being in an organisation. The
    // last-owner guard below still applies, so an organisation cannot be
    // abandoned without an owner.
    if (member.userId !== actorId) {
      const actor = await this.actor(orgId, actorId);
      assertOutranks(actor.role, member.role, 'remove');
    }

    if (member.role === 'owner') {
      const owners = await this.prisma.orgMember.count({ where: { orgId, role: 'owner' } });
      if (owners <= 1) throw new BadRequestException('Cannot remove the last owner');
    }

    await this.prisma.$transaction([
      this.prisma.orgMember.delete({ where: { id: memberId } }),
      // Otherwise the user keeps an `orgId` pointing at an organisation they
      // are no longer a member of, and every org-scoped read would still be
      // scoped to it.
      this.prisma.user.updateMany({
        where: { id: member.userId, orgId },
        data: { orgId: null },
      }),
    ]);
    return { removed: true };
  }
}
