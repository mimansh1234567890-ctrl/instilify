import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EscrowStatus, UserRole } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';

/**
 * The retention loop: campaign completed → creator saved → creator remembered
 * → creator rebooked.
 *
 * Deliberately the smallest thing that closes that loop, on the `CrmContact`
 * model that already exists. Not a CRM: no pipeline, no stages, no activity
 * feed. A brand that has just finished a good campaign needs to be able to
 * find that creator again in three months, and today it cannot — completion is
 * a terminal state with no next action, which is why nothing brings anyone
 * back.
 *
 * The private note and tags are the brand's own; they are never shown to the
 * creator, which is the whole reason they get written honestly.
 */

export type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

@Injectable()
export class SavedCreatorsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /** Everyone this brand has saved, with what they worked on together. */
  async list(ownerId: string, tag?: string, cursor?: string, take?: number) {
    const saved = await this.prisma.crmContact.findMany({
      where: {
        ownerId,
        deletedAt: null,
        linkedUserId: { not: null },
        ...(tag && { tags: { has: tag } }),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });

    // The point of saving someone is remembering what you did together, so the
    // history is part of the record rather than a second call.
    const creatorIds = saved.map((c) => c.linkedUserId!).filter(Boolean);
    const history = creatorIds.length
      ? await this.prisma.escrow.groupBy({
          by: ['creatorId'],
          where: { brandId: ownerId, creatorId: { in: creatorIds }, status: EscrowStatus.RELEASED },
          _count: { _all: true },
        })
      : [];
    const counts = new Map(history.map((h) => [h.creatorId, h._count._all]));

    return saved.map((c) => ({ ...c, completedCampaigns: counts.get(c.linkedUserId!) ?? 0 }));
  }

  /**
   * Saves a creator.
   *
   * Idempotent: saving twice updates the note rather than creating a second
   * row, which the unique key on `(ownerId, linkedUserId)` also enforces at the
   * database. A brand tapping the button twice should not end up with two of
   * the same person.
   */
  async save(
    ownerId: string,
    creatorId: string,
    input: { note?: string; tags?: string[] } = {},
    ctx: ActorContext = {},
  ) {
    if (ownerId === creatorId) throw new BadRequestException('You cannot save yourself');

    const creator = await this.prisma.user.findUnique({
      where: { id: creatorId },
      select: { id: true, name: true, email: true, avatarUrl: true, role: true },
    });
    if (!creator) throw new NotFoundException('Creator not found');
    if (creator.role !== UserRole.CREATOR) {
      throw new BadRequestException('That account is not a creator');
    }

    const tags = this.cleanTags(input.tags);
    const contact = await this.prisma.crmContact.upsert({
      where: { ownerId_linkedUserId: { ownerId, linkedUserId: creatorId } },
      create: {
        ownerId,
        linkedUserId: creatorId,
        name: creator.name,
        email: creator.email,
        avatarUrl: creator.avatarUrl,
        source: 'campaign',
        stage: 'active',
        notes: input.note?.trim() ?? '',
        tags,
      },
      update: {
        deletedAt: null,
        ...(input.note !== undefined && { notes: input.note.trim() }),
        ...(input.tags !== undefined && { tags }),
      },
    });

    await this.audit.record({
      userId: ownerId,
      action: 'creator.saved',
      resourceType: 'crm_contact',
      resourceId: contact.id,
      metadata: { creatorId },
      ...ctx,
    });
    return contact;
  }

  /** Soft-removes, so the note survives if they are saved again. */
  async remove(ownerId: string, creatorId: string, ctx: ActorContext = {}) {
    const removed = await this.prisma.crmContact.updateMany({
      where: { ownerId, linkedUserId: creatorId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (removed.count === 0) throw new NotFoundException('That creator is not saved');
    await this.audit.record({
      userId: ownerId,
      action: 'creator.unsaved',
      resourceType: 'crm_contact',
      resourceId: creatorId,
      ...ctx,
    });
    return { removed: true };
  }

  /**
   * What the brand and creator did together last time.
   *
   * This is the rebook payload, and it is deliberately *read only*. The old
   * price is shown, never reapplied: a rate agreed six months ago on a
   * different brief is a starting point for a conversation, not a decision the
   * platform gets to make on the brand's behalf. Rebooking therefore ends in a
   * fresh offer on a fresh application, which is the same negotiation path
   * every other deal goes through.
   */
  async rebookContext(ownerId: string, creatorId: string) {
    const escrows = await this.prisma.escrow.findMany({
      where: { brandId: ownerId, creatorId, status: EscrowStatus.RELEASED },
      orderBy: { releasedAt: 'desc' },
      take: 10,
      select: { campaignId: true, amount: true, creatorAmount: true, releasedAt: true },
    });
    if (escrows.length === 0) {
      throw new BadRequestException('You have not completed a campaign with this creator');
    }

    const last = escrows[0];
    const [campaign, application, milestones, review] = await Promise.all([
      this.prisma.campaign.findUnique({
        where: { id: last.campaignId },
        select: { id: true, title: true, brief: true, niche: true, platforms: true },
      }),
      this.prisma.campaignApplication.findFirst({
        where: { campaignId: last.campaignId, creatorId },
        select: { agreedAmount: true },
      }),
      this.prisma.milestone.findMany({
        where: { campaignId: last.campaignId, creatorId },
        orderBy: { sortOrder: 'asc' },
        select: { title: true, description: true, amount: true, status: true },
      }),
      this.prisma.review.findFirst({
        where: { campaignId: last.campaignId, reviewerId: ownerId, revieweeId: creatorId },
        select: { rating: true, comment: true },
      }),
    ]);

    return {
      creatorId,
      previousCampaign: campaign,
      completedTogether: escrows.length,
      lastCompletedAt: last.releasedAt,
      // Labelled as previous terms, not defaults, because that is what they
      // are. The brand confirms or changes them in the new negotiation.
      previousTerms: {
        agreedAmount: application?.agreedAmount ?? last.amount,
        milestones,
      },
      yourReview: review,
      note: 'Previous terms are shown for reference. Rebooking opens a fresh negotiation.',
    };
  }

  // ── internals ───────────────────────────────────────────────────────────

  private cleanTags(tags?: string[]) {
    if (!tags) return [];
    const cleaned = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
    if (cleaned.length > 20) throw new BadRequestException('That is too many tags');
    if (cleaned.some((t) => t.length > 32)) throw new BadRequestException('Tags must be short');
    return cleaned;
  }
}