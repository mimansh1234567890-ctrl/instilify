import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';
import * as crypto from 'crypto';

@Injectable()
export class ReferralsService {
  constructor(private prisma: PrismaService) {}

  async getMyCode(userId: string) {
    let code = await this.prisma.referralCode.findFirst({
      where: { userId, active: true },
    });

    if (!code) {
      // Create one automatically if they don't have it
      const randomStr = crypto.randomBytes(4).toString('hex').toUpperCase();
      const profile = await this.prisma.user.findUnique({ where: { id: userId }, select: { handle: true } });
      const base = profile?.handle ? profile.handle.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : 'REF';
      
      code = await this.prisma.referralCode.create({
        data: {
          userId,
          code: `${base}-${randomStr}`,
        },
      });
    }

    return code;
  }

  async listReferrals(userId: string, filters: { status?: string; take?: number } = {}) {
    const where: any = { referrerId: userId };
    if (filters.status) where.status = filters.status;

    return this.prisma.referral.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: clampTake(filters.take),
      include: {
        referred: { select: { id: true, name: true, avatarUrl: true, role: true, createdAt: true } },
      },
    });
  }

  async getStats(userId: string) {
    const [code, pending, converted] = await Promise.all([
      this.getMyCode(userId),
      this.prisma.referral.count({ where: { referrerId: userId, status: 'pending' } }),
      this.prisma.referral.count({ where: { referrerId: userId, status: 'converted' } }),
    ]);

    return {
      code,
      stats: {
        totalInvited: pending + converted,
        converted,
        pending,
        earned: code.totalEarned,
      },
    };
  }

  /** Apply a referral code (usually at signup). */
  async applyCode(userId: string, codeString: string) {
    const code = await this.prisma.referralCode.findUnique({
      where: { code: codeString.toUpperCase() },
    });
    if (!code || !code.active) throw new NotFoundException('Invalid or expired referral code');
    if (code.userId === userId) throw new BadRequestException('Cannot refer yourself');

    const existing = await this.prisma.referral.findUnique({ where: { referredId: userId } });
    if (existing) throw new BadRequestException('User was already referred');

    return this.prisma.referral.create({
      data: {
        referrerId: code.userId,
        referredId: userId,
        codeId: code.id,
        status: 'pending',
      },
    });
  }
}
