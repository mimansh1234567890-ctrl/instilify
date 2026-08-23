import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';

/**
 * Creating and reading the organisation itself.
 *
 * ── Why this had to exist before anything else here worked ─────────────
 *
 * `Organization`, `OrgMember` and the whole team-management surface were
 * already written, and all of it was unreachable: nothing ever created an
 * organisation, so `User.orgId` was always null and every team endpoint
 * answered "Organization required" no matter who asked.
 */
@Injectable()
export class OrganizationsService {
  constructor(private prisma: PrismaService) {}

  /**
   * A URL-safe name, made unique by suffix rather than by hoping.
   *
   * `slug` is unique in the schema, so two agencies called "Bright" is a P2002
   * out of `create` — surfaced to the second one as a bare failure with no
   * action they could take. The loop is bounded because an unbounded one is a
   * request that never returns.
   */
  private async uniqueSlug(name: string): Promise<string> {
    const base =
      name
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'org';

    for (let attempt = 0; attempt < 25; attempt++) {
      const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
      const taken = await this.prisma.organization.findUnique({ where: { slug } });
      if (!taken) return slug;
    }
    // Exhausting twenty-five names means the base is extremely common; a random
    // suffix is better than refusing to let somebody sign up.
    return `${base}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /**
   * Creates an organisation and makes the caller its owner.
   *
   * The membership row, the owner role and the pointer on the user are one
   * transaction. Any of them landing without the others produces an
   * organisation somebody created and cannot administer.
   */
  async create(userId: string, input: { name: string; industry?: string; website?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { orgId: true },
    });
    if (user?.orgId) {
      throw new BadRequestException('You already belong to an organisation');
    }

    const slug = await this.uniqueSlug(input.name);

    return this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { name: input.name, slug, industry: input.industry, website: input.website },
      });

      await tx.orgMember.create({
        data: { orgId: org.id, userId, role: 'owner' },
      });

      await tx.user.update({ where: { id: userId }, data: { orgId: org.id } });

      return org;
    });
  }

  /**
   * The organisation the caller belongs to, with their own role in it.
   *
   * The role is returned because every screen that shows a team needs to know
   * which controls to offer, and the alternative is the client guessing from
   * the member list.
   */
  async current(userId: string, orgId: string) {
    const org = await this.prisma.organization.findFirst({
      where: { id: orgId, deletedAt: null },
      select: {
        id: true, name: true, slug: true, logoUrl: true, industry: true,
        website: true, size: true, tier: true, createdAt: true,
        _count: { select: { members: true } },
      },
    });
    if (!org) throw new NotFoundException('Organisation not found');

    const membership = await this.prisma.orgMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
      select: { role: true, joinedAt: true },
    });

    return {
      ...org,
      memberCount: org._count.members,
      yourRole: membership?.role ?? null,
      joinedAt: membership?.joinedAt ?? null,
    };
  }

  /** Renaming does not re-slug: the old one may already be linked to. */
  async update(orgId: string, input: { name?: string; industry?: string; website?: string; size?: string }) {
    const changes = Object.fromEntries(
      Object.entries(input).filter(([, v]) => v !== undefined),
    );
    return this.prisma.organization.update({ where: { id: orgId }, data: changes });
  }
}
