import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class TeamsService {
  constructor(private prisma: PrismaService) {}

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
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('User must have an account before being invited to a team');

    const existing = await this.prisma.orgMember.findUnique({
      where: { orgId_userId: { orgId, userId: user.id } },
    });
    if (existing) throw new BadRequestException('User is already a team member');

    return this.prisma.orgMember.create({
      data: {
        orgId,
        userId: user.id,
        role,
        invitedBy: inviterId,
      },
      include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
    });
  }

  async updateRole(orgId: string, memberId: string, role: string) {
    const member = await this.prisma.orgMember.findUnique({ where: { id: memberId } });
    if (!member || member.orgId !== orgId) throw new NotFoundException('Member not found');

    if (member.role === 'owner' && role !== 'owner') {
      const owners = await this.prisma.orgMember.count({ where: { orgId, role: 'owner' } });
      if (owners <= 1) throw new BadRequestException('Cannot demote the last owner');
    }

    return this.prisma.orgMember.update({
      where: { id: memberId },
      data: { role },
    });
  }

  async removeMember(orgId: string, memberId: string) {
    const member = await this.prisma.orgMember.findUnique({ where: { id: memberId } });
    if (!member || member.orgId !== orgId) throw new NotFoundException('Member not found');

    if (member.role === 'owner') {
      const owners = await this.prisma.orgMember.count({ where: { orgId, role: 'owner' } });
      if (owners <= 1) throw new BadRequestException('Cannot remove the last owner');
    }

    await this.prisma.orgMember.delete({ where: { id: memberId } });
    return { removed: true };
  }
}
