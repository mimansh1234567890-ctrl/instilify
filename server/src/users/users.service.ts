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

  /**
   * The fields a user may change about themselves.
   *
   * Enforced at runtime, not by the parameter's type. The controller passed
   * `@Body() body: any` straight through, and a TypeScript signature is gone
   * by the time this runs — so the object handed to `prisma.user.update` was
   * whatever the client sent. `role: "ADMIN"` and `passwordHash` were both
   * writable that way, which is account takeover and privilege escalation
   * through a profile form.
   */
  private static readonly EDITABLE_PROFILE_FIELDS = ['name', 'bio', 'avatarUrl', 'handle'] as const;

  async updateProfile(id: string, data: Record<string, unknown>) {
    const clean: Record<string, unknown> = {};
    for (const field of UsersService.EDITABLE_PROFILE_FIELDS) {
      if (data?.[field] !== undefined) clean[field] = data[field];
    }

    const user = await this.prisma.user.update({ where: { id }, data: clean });
    // The old version returned the row as Prisma gave it back, hash included.
    const { passwordHash, ...safe } = user;
    return safe;
  }

  /** Same reasoning as above: `verified`, ratings and counts are not self-serve. */
  private static readonly EDITABLE_CREATOR_FIELDS = [
    'niche', 'category', 'totalFollowers', 'avgEngagement', 'ratePerPost',
    'platforms', 'locationCountry', 'locationCity',
    'instagramHandle', 'tiktokHandle', 'youtubeHandle',
  ] as const;

  async updateCreatorProfile(userId: string, input: Record<string, unknown>) {
    const data: Record<string, unknown> = {};
    for (const field of UsersService.EDITABLE_CREATOR_FIELDS) {
      if (input?.[field] !== undefined) data[field] = input[field];
    }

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
