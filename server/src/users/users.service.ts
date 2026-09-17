import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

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
   * Somebody else's profile, as the rest of the product may see it.
   *
   * There was no way to fetch one at all — `findById` is only reachable
   * through `/users/me` — so the creator and brand detail screens had nothing
   * to render and showed a hardcoded person to everyone.
   *
   * Selected field by field rather than spread-minus-password. `findById`
   * strips `passwordHash` and returns everything else, which is right for
   * your own record and wrong for a stranger's: it would hand out email,
   * push token and provider ids to any signed-in account.
   */
  async findPublicProfile(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        name: true,
        handle: true,
        avatarUrl: true,
        bannerUrl: true,
        bio: true,
        role: true,
        verified: true,
        createdAt: true,
        creatorProfile: {
          select: {
            niche: true, category: true, totalFollowers: true, avgEngagement: true,
            ratePerPost: true, platforms: true, locationCountry: true, locationCity: true,
            instagramHandle: true, tiktokHandle: true, youtubeHandle: true,
          },
        },
        brandProfile: { select: { companyName: true, industry: true, website: true } },
        // Read here rather than in a second query: what a stranger is shown has
        // to be decided in the same breath as fetching it, or some future
        // caller returns the row before the check runs.
        privacy: {
          select: { showAudienceSize: true, showRates: true },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const { privacy, ...rest } = user;

    /**
     * Absent means default, and the default is to show.
     *
     * A row only exists once someone has changed something, so treating a
     * missing row as "hide" would silently make every existing creator
     * invisible the moment this shipped.
     */
    const showAudienceSize = privacy?.showAudienceSize ?? true;
    const showRates = privacy?.showRates ?? true;

    if (!rest.creatorProfile || (showAudienceSize && showRates)) return rest;

    /**
     * Omitted, not zeroed.
     *
     * Returning 0 followers would be a statement about the account rather than
     * a refusal to answer, and a client cannot tell the two apart. Dropping the
     * keys lets the profile screen say nothing at all, which is the truth.
     */
    const { totalFollowers, avgEngagement, ratePerPost, ...creatorProfile } = rest.creatorProfile;

    return {
      ...rest,
      creatorProfile: {
        ...creatorProfile,
        ...(showAudienceSize ? { totalFollowers, avgEngagement } : {}),
        ...(showRates ? { ratePerPost } : {}),
      },
    };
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
  // `phone` is here because the payment provider requires one on every order;
  // a brand with no phone cannot fund an escrow at all.
  private static readonly EDITABLE_PROFILE_FIELDS = ['name', 'bio', 'avatarUrl', 'handle', 'phone'] as const;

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
    'niche', 'category', 'totalFollowers', 'avgEngagement',
    /*
     * All four rates, not just the post.
     *
     * `ratePerStory`, `ratePerReel` and `ratePerVideo` have been on
     * CreatorProfile since the beginning and only `ratePerPost` was ever
     * reachable — so a creator could price a post and had no way to price the
     * three formats brands most often ask for. The rate card screen read an
     * endpoint that returned an empty array, which is why it looked like a
     * feature that did not exist rather than three missing lines here.
     */
    'ratePerPost', 'ratePerStory', 'ratePerReel', 'ratePerVideo',
    'platforms', 'locationCountry', 'locationCity',
    /*
     * Three more columns that existed with nothing able to write to them —
     * exactly the case the rates above describe. A brand can now search on
     * language, on what a creator will take, and on whether they are free when
     * the work has to happen; none of that was answerable while these were
     * unreachable.
     */
    'languages', 'minimumBudget', 'available', 'availableFrom', 'availableUntil',
    'instagramHandle', 'tiktokHandle', 'youtubeHandle',
    // Self-declared reach, with a screenshot a brand can judge for itself.
    'followerProofUrl',
  ] as const;

  /**
   * A brand's company details.
   *
   * `BrandProfile` has existed since the beginning with nothing writing to it,
   * so onboarding collected a company name and industry and dropped them on
   * the floor — the brand filled in a form and the next screen showed an empty
   * profile. Upserted because a brand that signed up before this has no row.
   */
  private static readonly EDITABLE_BRAND_FIELDS = ['companyName', 'industry', 'website'] as const;

  async updateBrandProfile(userId: string, input: Record<string, unknown>) {
    const data: Record<string, unknown> = {};
    for (const field of UsersService.EDITABLE_BRAND_FIELDS) {
      if (input[field] !== undefined) data[field] = input[field];
    }
    return this.prisma.brandProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }

  async updateCreatorProfile(userId: string, input: Record<string, unknown>) {
    const data: Record<string, unknown> = {};
    /**
     * Stamp when a reach claim was last made.
     *
     * Follower counts here are typed in by the creator — Instagram data is not
     * connected, and a number a brand spends money on is the worst possible
     * place to imply verification. The date is what lets a brand see that a
     * "500k" claim is eighteen months old.
     */
    if (input.totalFollowers !== undefined) data.followersUpdatedAt = new Date();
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
