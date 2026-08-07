import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { ContentPlatform } from '@prisma/client';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { creatorProfile: true, brandProfile: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const { passwordHash, ...safe } = user;
    return safe;
  }

  async updateProfile(id: string, data: {
    name?: string;
    bio?: string;
    avatarUrl?: string;
    handle?: string;
  }) {
    return this.prisma.user.update({ where: { id }, data });
  }

  async updateCreatorProfile(userId: string, data: {
    niche?: string;
    category?: string;
    totalFollowers?: number;
    avgEngagement?: number;
    ratePerPost?: number;
    platforms?: ContentPlatform[];
    locationCountry?: string;
    locationCity?: string;
    instagramHandle?: string;
    tiktokHandle?: string;
    youtubeHandle?: string;
  }) {
    return this.prisma.creatorProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }

  async updatePushToken(userId: string, pushToken: string) {
    return this.prisma.user.update({ where: { id: userId }, data: { pushToken } });
  }
}
