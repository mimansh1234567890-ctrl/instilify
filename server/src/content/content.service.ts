import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ContentFormat,
  ContentPlatform,
  LicenceScope,
  OutcomeWindow,
  Prisma,
  ProvenanceSource,
} from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { ScheduledTaskService, withinISTBusinessHours } from '../scheduler/scheduled-task.service';
import { key, THRESHOLDS } from '../scheduler/task-registry';
import { licenceTerm } from './licence-rules';

/**
 * The verified work record.
 *
 * `MilestoneDeliverable` is work *submitted for review* — versioned, immutable,
 * one verdict per version. `Content` is what exists in the world after the
 * verdict was yes. The deliverable is frozen at approval; the content goes on
 * living, and that afterlife is where the product's value is: it gets
 * published, licensed, boosted, renewed, and eventually taken down.
 *
 * The system this enables can answer, with provenance on every clause: *this
 * creator made this, it was approved on this date, published here, under these
 * rights, it stayed up this long, they were paid this much, and it did this.*
 * Instagram and a spreadsheet cannot produce that sentence, because the work
 * and the money live in different companies' systems.
 *
 * **Nothing here moves money.** It attaches to the money spine at exactly one
 * point — the approval transition — and reads nothing from the ledger.
 */

/** A creator-typed platform metric, before anything has verified it. */
export type ReportedMetrics = {
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  clicks?: number;
};

@Injectable()
export class ContentService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private tasks: ScheduledTaskService,
  ) {}

  /**
   * Called from the approval transition, and nowhere else.
   *
   * Approval is the canonical boundary: a submission is a proposal, a rejected
   * version produced nothing, and only a yes creates something that exists.
   *
   * Idempotent by constraint rather than by convention — `approvedDeliverableId`
   * is unique, so a repeated approval cannot mint a second content item even if
   * two requests race. The P2002 path returns the row that won, exactly as
   * `LedgerPosting` already does for money.
   *
   * Never throws into the caller. A failure here must not roll back an approval
   * the brand has made and the creator has been told about; the deliverable is
   * still approved, and the content can be backfilled from it.
   */
  async createOnApproval(params: {
    deliverableId: string;
    milestoneId: string;
    campaignId: string;
    creatorId: string;
    brandId: string;
    platform?: ContentPlatform | null;
  }) {
    try {
      const content = await this.prisma.content.create({
        data: {
          approvedDeliverableId: params.deliverableId,
          milestoneId: params.milestoneId,
          campaignId: params.campaignId,
          creatorId: params.creatorId,
          brandId: params.brandId,
          ...(params.platform && { platform: params.platform }),
          format: this.formatFor(params.platform),
        },
      });

      await this.audit.record({
        userId: params.brandId,
        action: 'content.created',
        resourceType: 'content',
        resourceId: content.id,
        metadata: {
          campaignId: params.campaignId,
          creatorId: params.creatorId,
          deliverableId: params.deliverableId,
        },
      });

      return content;
    } catch (err) {
      if (this.isDuplicate(err)) {
        // Already recorded. The approval is being replayed, which is fine.
        return this.prisma.content.findUnique({
          where: { approvedDeliverableId: params.deliverableId },
        });
      }
      return null;
    }
  }

  /** Everything produced on a campaign, for the brand that owns it. */
  async getLibrary(userId: string) {
    const assets = await this.prisma.content.findMany({
      where: { OR: [{ creatorId: userId }, { brandId: userId }] },
      include: {
        campaign: true,
        creator: { select: { id: true, name: true, avatarUrl: true, handle: true } },
        brand: { select: { id: true, name: true, avatarUrl: true, handle: true } },
        publications: true,
        licences: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return { assets };
  }

  async getPerformance(userId: string) {
    const metrics = await this.prisma.contentOutcome.findMany({
      where: { content: { OR: [{ creatorId: userId }, { brandId: userId }] } },
      include: {
        content: { include: { campaign: true, creator: true, brand: true } },
        publication: true,
      },
      orderBy: { capturedAt: 'desc' },
    });
    return { metrics };
  }

  async getReviews(userId: string) {
    // Deliverables pending review for campaigns involving the user
    const reviews = await this.prisma.milestoneDeliverable.findMany({
      where: {
        status: 'SUBMITTED',
        milestone: {
          OR: [
            { campaign: { brandId: userId } },
            { creatorId: userId },
          ],
        },
      },
      include: {
        milestone: { include: { campaign: true } },
        submittedBy: { select: { id: true, name: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return { reviews };
  }

  async getSchedule(userId: string) {
    const scheduled = await this.prisma.calendarEvent.findMany({
      where: {
        userId,
        startTime: { gte: new Date() },
      },
      orderBy: { startTime: 'asc' },
    });
    return { scheduled };
  }

  async getDocuments(userId: string) {
    const documents = await this.prisma.file.findMany({
      where: {
        userId,
        OR: [
          { mimeType: { contains: 'pdf' } },
          { mimeType: { contains: 'document' } },
          { name: { contains: '.pdf' } },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    return { documents };
  }

  async uploadDocument(userId: string, name: string, type: string) {
    const file = await this.prisma.file.create({
      data: {
        userId,
        name,
        originalName: name,
        storageKey: `dummy/${userId}/${Date.now()}_${name}`,
        // Since we are mocking the actual file upload for Phase 0,
        // we'll just set a dummy URL and infer a mimeType based on type
        url: `https://dummy-storage.com/${userId}/${Date.now()}_${name}`,
        mimeType: type === 'contract' ? 'application/pdf' : 'application/octet-stream',
        size: Math.floor(Math.random() * 5000000) + 10000,
        metadata: { docType: type, status: 'verified' }
      }
    });

    return { success: true, document: file };
  }

  async getFiles(userId: string) {
    const files = await this.prisma.file.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return { files };
  }

  async forCampaign(campaignId: string, userId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { brandId: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    // The brand sees everything on their campaign; a creator sees only theirs.
    const mine = campaign.brandId === userId ? {} : { creatorId: userId };
    return this.prisma.content.findMany({
      where: { campaignId, ...mine },
      include: { publications: true, licences: true, outcomes: { orderBy: { capturedAt: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** One content item, to either party. */
  async findById(id: string, userId: string) {
    const content = await this.prisma.content.findUnique({
      where: { id },
      include: {
        publications: { orderBy: { publishedAt: 'asc' } },
        licences: { orderBy: { createdAt: 'desc' } },
        outcomes: { orderBy: { capturedAt: 'desc' } },
        campaign: { select: { id: true, title: true } },
      },
    });
    if (!content) throw new NotFoundException('Content not found');
    this.assertParty(content, userId);
    return content;
  }

  /**
   * Records where the content went live.
   *
   * A URL a creator typed is *reported*, never *verified* — those are different
   * claims and the model refuses to conflate them. `PLATFORM_API` may only be
   * written by code that actually called one, which nothing does yet, so every
   * row today is honestly `CREATOR_REPORTED` or `BRAND_REPORTED`.
   *
   * Several publications per content item is the normal case: the same reel on
   * Instagram, YouTube Shorts and TikTok is one piece of work published three
   * times, not three pieces of work.
   */
  async addPublication(
    contentId: string,
    userId: string,
    input: { platform: ContentPlatform; url: string; publishedAt?: string | Date },
  ) {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true, creatorId: true, brandId: true },
    });
    if (!content) throw new NotFoundException('Content not found');
    this.assertParty(content, userId);

    const url = input.url.trim();
    if (!/^https?:\/\//i.test(url)) {
      throw new BadRequestException('A publication needs the public link to the post');
    }

    const publishedAt = input.publishedAt ? new Date(input.publishedAt) : new Date();
    if (Number.isNaN(publishedAt.getTime())) {
      throw new BadRequestException('That publication date is not a date');
    }
    // A post cannot have gone live in the future, and a licence clock that
    // starts in the future would expire late.
    if (publishedAt.getTime() > Date.now() + 60_000) {
      throw new BadRequestException('A publication date cannot be in the future');
    }

    const publication = await this.prisma.contentPublication
      .create({
        data: {
          contentId,
          platform: input.platform,
          url,
          publishedAt,
          // Who said so, recorded rather than assumed.
          verificationMethod:
            userId === content.brandId
              ? ProvenanceSource.BRAND_REPORTED
              : ProvenanceSource.CREATOR_REPORTED,
          lastSeenLiveAt: publishedAt,
        },
      })
      .catch((err) => {
        if (this.isDuplicate(err)) {
          throw new BadRequestException('That link is already recorded against this content');
        }
        throw err;
      });

    await this.audit.record({
      userId,
      action: 'content.published',
      resourceType: 'content',
      resourceId: contentId,
      metadata: { publicationId: publication.id, platform: input.platform, url },
    });

    /**
     * The licence clock starts here.
     *
     * A brand licensing thirty days of usage is buying thirty days of the post
     * being live — not thirty days from the day they signed. Any licence on
     * this content still waiting for a start date gets one now.
     */
    await this.startLicenceClocks(contentId, publication.id, publishedAt);

    /**
     * Ask about this post later.
     *
     * Anchored to `publishedAt` and nothing else — not the deal, not funding,
     * not approval. A post published today is measured seven and thirty days
     * from today, whatever the deal around it did.
     *
     * The keys are the publication's, so replaying a publication event
     * schedules nothing new, and two posts of the same content each get their
     * own pair of reminders.
     */
    for (const [kind, days] of [
      ['content-outcome-t7', THRESHOLDS.outcomeWindowDays.t7],
      ['content-outcome-t30', THRESHOLDS.outcomeWindowDays.t30],
    ] as const) {
      await this.tasks.schedule({
        kind,
        idempotencyKey:
          kind === 'content-outcome-t7' ? key.outcomeT7(publication.id) : key.outcomeT30(publication.id),
        runAt: withinISTBusinessHours(new Date(publishedAt.getTime() + days * 86_400_000)),
        payload: { id: publication.id },
      });
    }

    return publication;
  }

  /**
   * Attaches structured rights to content.
   *
   * This is what replaces `Offer.usageRights`, which was a sentence: a legal
   * term stored in a form that cannot be queried, cannot expire and cannot be
   * renewed. Only the brand grants themselves rights — they are the party
   * acquiring them, and a creator writing their own licence terms after the
   * fact would be rewriting the deal.
   */
  async addLicence(
    contentId: string,
    userId: string,
    input: {
      scope: LicenceScope;
      territory?: string;
      durationDays?: number;
      exclusivityDays?: number;
      exclusivityScope?: string;
      renewable?: boolean;
    },
  ) {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true, brandId: true, creatorId: true },
    });
    if (!content) throw new NotFoundException('Content not found');
    if (content.brandId !== userId) {
      throw new ForbiddenException('Only the brand on this deal can record its usage rights');
    }
    /*
     * A paid-media licence needs an end date; an organic one or a buyout may
     * stand without one. `licence-rules.ts` carries the reasoning.
     */
    const term = licenceTerm(input.scope, input.durationDays);
    if (!term.ok) throw new BadRequestException(term.reason);

    // The earliest publication is the one that starts the clock; later
    // republication does not extend a term the brand already began using.
    const first = await this.prisma.contentPublication.findFirst({
      where: { contentId },
      orderBy: { publishedAt: 'asc' },
      select: { id: true, publishedAt: true },
    });

    const licence = await this.prisma.contentLicence.create({
      data: {
        contentId,
        scope: input.scope,
        territory: input.territory?.trim() || 'IN',
        durationDays: input.durationDays ?? null,
        exclusivityDays: input.exclusivityDays ?? null,
        exclusivityScope: input.exclusivityScope?.trim() ?? '',
        renewable: input.renewable ?? false,
        ...(first && {
          publicationId: first.id,
          startsAt: first.publishedAt,
          expiresAt: this.expiry(first.publishedAt, input.durationDays),
        }),
      },
    });

    await this.audit.record({
      userId,
      action: 'content.licensed',
      resourceType: 'content',
      resourceId: contentId,
      metadata: { licenceId: licence.id, scope: input.scope, durationDays: input.durationDays ?? null },
    });

    // A term with a known end books its own expiry. One without a start date
    // gets scheduled when publication gives it one.
    await this.scheduleLicenceExpiry(licence.id, licence.expiresAt);

    return licence;
  }

  /**
   * A renewal is a new licence pointing at the old one.
   *
   * The previous term is never mutated. Rewriting it would destroy the record
   * of what was actually agreed at the time, which is the only reason any of
   * this is worth storing.
   */
  async renewLicence(licenceId: string, userId: string, durationDays: number) {
    const previous = await this.prisma.contentLicence.findUnique({
      where: { id: licenceId },
      include: { content: { select: { brandId: true } } },
    });
    if (!previous) throw new NotFoundException('Licence not found');
    if (previous.content.brandId !== userId) throw new ForbiddenException();
    if (!previous.renewable) {
      throw new BadRequestException('This licence was not agreed as renewable');
    }
    if (durationDays <= 0) throw new BadRequestException('A renewal must be at least a day');

    // The new term starts where the old one ended, so the two do not overlap.
    const startsAt = previous.expiresAt ?? new Date();

    const renewed = await this.prisma.contentLicence
      .create({
        data: {
          contentId: previous.contentId,
          publicationId: previous.publicationId,
          scope: previous.scope,
          territory: previous.territory,
          durationDays,
          startsAt,
          expiresAt: this.expiry(startsAt, durationDays),
          exclusivityDays: previous.exclusivityDays,
          exclusivityScope: previous.exclusivityScope,
          renewable: previous.renewable,
          renewedFromId: previous.id,
        },
      })
      .catch((err) => {
        if (this.isDuplicate(err)) {
          throw new BadRequestException('This licence has already been renewed');
        }
        throw err;
      });

    await this.audit.record({
      userId,
      action: 'content.licence_renewed',
      resourceType: 'content',
      resourceId: previous.contentId,
      metadata: { from: previous.id, to: renewed.id, durationDays },
    });

    await this.scheduleLicenceExpiry(renewed.id, renewed.expiresAt);

    return renewed;
  }

  /**
   * A measurement, at a moment, from a named source.
   *
   * Snapshots rather than a mutable row: performance changes, and overwriting
   * it would destroy the only thing that makes it useful later — what it looked
   * like at day 7 against day 30.
   *
   * `source` is set from who is asking, never from what they send. A creator
   * cannot mark their own figure `PLATFORM_API`; nothing may write that value
   * until something actually calls an API.
   */
  async recordOutcome(
    contentId: string,
    userId: string,
    input: { publicationId: string; window?: OutcomeWindow; metrics: ReportedMetrics },
  ) {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { id: true, creatorId: true, brandId: true },
    });
    if (!content) throw new NotFoundException('Content not found');
    this.assertParty(content, userId);

    /**
     * An outcome measures a post, so it must name one.
     *
     * The same content on Instagram and on YouTube Shorts has two audiences and
     * two sets of numbers; attaching a figure to the content alone could not
     * say which, and could not hold both. Checked against *this* content so a
     * publication id from somebody else's post cannot be borrowed.
     */
    const publication = await this.prisma.contentPublication.findFirst({
      where: { id: input.publicationId, contentId },
      select: { id: true },
    });
    if (!publication) {
      throw new BadRequestException('That publication does not belong to this content');
    }

    const m = input.metrics ?? {};
    for (const [key, value] of Object.entries(m)) {
      if (value === undefined) continue;
      if (!Number.isInteger(value) || value < 0) {
        throw new BadRequestException(`${key} must be a whole number that is not negative`);
      }
    }

    const window = input.window ?? OutcomeWindow.MANUAL;
    const source =
      userId === content.brandId ? ProvenanceSource.BRAND_REPORTED : ProvenanceSource.CREATOR_REPORTED;

    const data = {
      contentId,
      publicationId: publication.id,
      window,
      source,
      reportedById: userId,
      views: BigInt(m.views ?? 0),
      likes: BigInt(m.likes ?? 0),
      comments: BigInt(m.comments ?? 0),
      shares: BigInt(m.shares ?? 0),
      saves: BigInt(m.saves ?? 0),
      clicks: BigInt(m.clicks ?? 0),
    };

    const outcome = await this.prisma.contentOutcome.create({ data }).catch((err) => {
      if (this.isDuplicate(err)) {
        // DAY_7 and DAY_30 are written once. A correction is a new MANUAL row,
        // which keeps both the original figure and the correction.
        throw new BadRequestException(
          `A ${window} snapshot already exists for this post. Add a manual one instead — snapshots are not overwritten.`,
        );
      }
      throw err;
    });

    await this.audit.record({
      userId,
      action: 'content.outcome_recorded',
      resourceType: 'content',
      resourceId: contentId,
      metadata: { outcomeId: outcome.id, window, source },
    });

    return outcome;
  }

  /** The creator decides what appears on their public card. Nobody else. */
  async setFeatured(contentId: string, userId: string, featured: boolean) {
    const content = await this.prisma.content.findUnique({
      where: { id: contentId },
      select: { creatorId: true },
    });
    if (!content) throw new NotFoundException('Content not found');
    if (content.creatorId !== userId) {
      throw new ForbiddenException('Only the creator who made this can feature it');
    }
    return this.prisma.content.update({
      where: { id: contentId },
      data: { featuredOnProfile: featured },
      select: { id: true, featuredOnProfile: true },
    });
  }

  // ── internals ──────────────────────────────────────────────────────

  /**
   * Gives a start date to every licence still waiting for one.
   *
   * A brand usually agrees terms before the post exists, so the licence is
   * written first and the clock cannot start until publication. Scoped to rows
   * with no `startsAt` so a second publication cannot restart a term the brand
   * has already been using.
   */
  private async startLicenceClocks(contentId: string, publicationId: string, publishedAt: Date) {
    const waiting = await this.prisma.contentLicence.findMany({
      where: { contentId, startsAt: null },
      select: { id: true, durationDays: true },
    });
    for (const licence of waiting) {
      const expiresAt = this.expiry(publishedAt, licence.durationDays);
      await this.prisma.contentLicence.update({
        where: { id: licence.id },
        data: { publicationId, startsAt: publishedAt, expiresAt },
      });
      // Now that the term has an end, it can be scheduled.
      await this.scheduleLicenceExpiry(licence.id, expiresAt);
    }
  }

  /** Perpetual terms have no expiry to schedule, which is not an error. */
  private async scheduleLicenceExpiry(licenceId: string, expiresAt: Date | null) {
    if (!expiresAt) return;
    await this.tasks.schedule({
      kind: 'licence-expiry',
      idempotencyKey: key.licenceExpiry(licenceId),
      runAt: expiresAt,
      payload: { id: licenceId },
    });
  }

  /** Null duration means perpetual, which is a real thing a buyout can be. */
  private expiry(startsAt: Date, durationDays?: number | null): Date | null {
    if (!durationDays) return null;
    return new Date(startsAt.getTime() + durationDays * 86_400_000);
  }

  private formatFor(platform?: ContentPlatform | null): ContentFormat {
    switch (platform) {
      case ContentPlatform.INSTAGRAM:
        return ContentFormat.REEL;
      case ContentPlatform.YOUTUBE:
        return ContentFormat.VIDEO;
      case ContentPlatform.TIKTOK:
        return ContentFormat.SHORT;
      default:
        return ContentFormat.OTHER;
    }
  }

  private assertParty(content: { creatorId: string; brandId: string }, userId: string) {
    if (content.creatorId !== userId && content.brandId !== userId) {
      // Same convention as contracts: a non-party is told it does not exist.
      throw new NotFoundException('Content not found');
    }
  }

  private isDuplicate(err: unknown): boolean {
    return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
  }
}
