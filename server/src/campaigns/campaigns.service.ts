import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { copyTitle, duplicateData } from './duplicate';
import { AuditService } from '../audit/audit.service';
import { clampTake } from '../common/pagination';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { CampaignStatus, ApplicationStatus, ContentPlatform, EscrowStatus, DisputeStatus, NotificationType, Prisma, UserRole } from '@prisma/client';
import { fromMinor, rupees } from '../common/money';

type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

@Injectable()
export class CampaignsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifier: DealNotifier,
  ) {}

  async create(brandId: string, data: {
    title: string;
    description?: string;
    brief?: string;
    budgetTotal?: number;
    maxCreators?: number;
    niche?: string;
    platforms?: ContentPlatform[];
    // ISO strings: JSON has no Date, so the boundary converts rather than
    // pretending the client can send one.
    startDate?: string | Date;
    endDate?: string | Date;
    applicationDeadline?: string | Date;
    status?: CampaignStatus;
    /** `[{ format, quantity, platform?, notes? }]` — what the creator makes. */
    deliverables?: unknown[];
    requirements?: string;
    dos?: string[];
    donts?: string[];
    revisionLimit?: number;
    usageRights?: string;
  }) {
    /**
     * A campaign created as ACTIVE is published.
     *
     * The DTO accepted `status` and this method dropped it, so every campaign
     * was created DRAFT no matter what the form said — and the app's own toast
     * announced it was "now active". The brand then could not invite anyone
     * ("this campaign is not open") or receive applications, with nothing on
     * screen explaining why, because as far as they had been told it was live.
     *
     * Only the two open states may be set at creation; everything else is a
     * lifecycle transition that belongs to `update`, which has its own rules
     * about settling escrow before a campaign can be closed.
     */
    const opening =
      data.status === CampaignStatus.ACTIVE || data.status === CampaignStatus.REVIEW
        ? data.status
        : CampaignStatus.DRAFT;

    /**
     * A campaign belongs to the organisation of whoever created it.
     *
     * `Campaign.orgId` existed and nothing ever set it, so every agency view
     * aggregated over an empty set — an agency running real work still saw
     * zeros. Read here rather than passed in: the caller should not be able to
     * file a campaign under an organisation they do not belong to.
     */
    const creator = await this.prisma.user.findUnique({
      where: { id: brandId },
      select: { orgId: true },
    });

    return this.prisma.campaign.create({
      data: {
        brandId,
        orgId: creator?.orgId ?? null,
        status: opening,
        title: data.title,
        description: data.description || '',
        brief: data.brief,
        /**
         * Paise, as BigInt, matching every other monetary column. The DTO
         * validates it as `@IsInt()` so this is the integer-to-bigint boundary.
         */
        budgetTotal: BigInt(data.budgetTotal ?? 0),
        maxCreators: data.maxCreators,
        niche: data.niche,
        platforms: data.platforms,
        startDate: data.startDate ? new Date(data.startDate) : undefined,
        endDate: data.endDate ? new Date(data.endDate) : undefined,
        applicationDeadline: data.applicationDeadline ? new Date(data.applicationDeadline) : undefined,
        /**
         * The brief, stored rather than dropped.
         *
         * These columns have existed since the schema was written and nothing
         * ever wrote them, so every campaign was a title and a number and a
         * creator had to guess the job before applying to it.
         */
        ...(data.deliverables && { deliverables: data.deliverables as never }),
        ...(data.requirements !== undefined && { requirements: data.requirements }),
        ...(data.dos && { dos: data.dos }),
        ...(data.donts && { donts: data.donts }),
        // Terms that seed the first offer; kept on metadata so they travel with
        // the campaign without inventing columns the model does not have.
        ...((data.revisionLimit !== undefined || data.usageRights !== undefined) && {
          metadata: {
            ...(data.revisionLimit !== undefined && { revisionLimit: data.revisionLimit }),
            ...(data.usageRights !== undefined && { usageRights: data.usageRights }),
          } as never,
        }),
      },
    });
  }

  async findAll(filters?: {
    status?: CampaignStatus;
    niche?: string;
    brandId?: string;
    /** Paise. A creator's real question is "is this worth my time". */
    minBudget?: number;
    maxBudget?: number;
    page?: number;
    limit?: number;
  }) {
    const page = filters?.page || 1;
    const limit = filters?.limit || 20;

    const [campaigns, total] = await Promise.all([
      this.prisma.campaign.findMany({
        where: {
          ...(filters?.status && { status: filters.status }),
          ...(filters?.niche && { niche: { contains: filters.niche, mode: 'insensitive' as const } }),
          ...(filters?.brandId && { brandId: filters.brandId }),
          /**
           * Budget filtering happens here, not on the client.
           *
           * The app filtered a page of twenty campaigns it had already
           * downloaded, so "campaigns over ₹20,000" meant "the ones on this
           * page over ₹20,000" — which looks like a filter and is closer to a
           * coincidence.
           */
          ...((filters?.minBudget != null || filters?.maxBudget != null) && {
            budgetTotal: {
              ...(filters.minBudget != null && { gte: BigInt(filters.minBudget) }),
              ...(filters.maxBudget != null && { lte: BigInt(filters.maxBudget) }),
            },
          }),
        },
        include: {
          brand: { select: { id: true, name: true, avatarUrl: true } },
          _count: { select: { applications: true, milestones: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.campaign.count({
        where: {
          ...(filters?.status && { status: filters.status }),
          ...(filters?.niche && { niche: { contains: filters.niche, mode: 'insensitive' as const } }),
          ...(filters?.brandId && { brandId: filters.brandId }),
          /**
           * Budget filtering happens here, not on the client.
           *
           * The app filtered a page of twenty campaigns it had already
           * downloaded, so "campaigns over ₹20,000" meant "the ones on this
           * page over ₹20,000" — which looks like a filter and is closer to a
           * coincidence.
           */
          ...((filters?.minBudget != null || filters?.maxBudget != null) && {
            budgetTotal: {
              ...(filters.minBudget != null && { gte: BigInt(filters.minBudget) }),
              ...(filters.maxBudget != null && { lte: BigInt(filters.maxBudget) }),
            },
          }),
        },
      }),
    ]);

    return { campaigns, total, page, totalPages: Math.ceil(total / limit) };
  }

  /**
   * A campaign as the caller is entitled to see it.
   *
   * The listing itself is meant to be browsable — that is the marketplace. Its
   * *applications* and *escrows* are not: they name every creator who pitched
   * and how much money is held. This returned all of it to any authenticated
   * user, so a competitor could read a brand's entire applicant list and
   * budget position from the campaign id alone.
   *
   * The brand that owns it sees everything. A creator sees the listing plus
   * their own application, because they need to know where their pitch stands.
   */
  async findById(id: string, userId?: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id },
      include: {
        brand: { select: { id: true, name: true, avatarUrl: true } },
        applications: {
          include: { creator: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
        },
        milestones: { orderBy: { createdAt: 'asc' } },
        escrows: true,
      },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    if (userId && campaign.brandId === userId) return campaign;
    return {
      ...campaign,
      applications: campaign.applications.filter((a) => a.creatorId === userId),
      escrows: [],
      // Milestones were returned unfiltered while applications and escrows were
      // scoped — so any authenticated caller holding a campaign id, and ids are
      // listed publicly, could read a competitor's milestone titles, amounts,
      // stage, assigned creator and deliverable URL. A creator sees only their
      // own; everyone else sees none. `GET /campaigns/:id/milestones` already
      // answered this correctly, and the two now agree.
      milestones: campaign.milestones.filter((m) => userId != null && m.creatorId === userId),
    };
  }

  /**
   * What a brand may change about its own campaign.
   *
   * Whitelisted at runtime because the controller takes `@Body() body: any`
   * and the type annotation here is erased before it can stop anything. The
   * unfiltered version reached `prisma.campaign.update` with whatever was
   * posted, so `brandId` was writable — one brand could hand another's
   * campaign to itself — as were `acceptedCount` and the escrow relations.
   */
  private static readonly EDITABLE_FIELDS = [
    'title', 'description', 'brief', 'budgetTotal', 'status',
    'maxCreators', 'niche', 'platforms', 'startDate', 'endDate',
    // The brief itself, which could be created but never corrected — a typo in
    // the deliverable list was permanent.
    'applicationDeadline', 'deliverables', 'requirements', 'dos', 'donts',
  ] as const;

  async update(id: string, brandId: string, input: Record<string, unknown> | object) {
    const campaign = await this.prisma.campaign.findUnique({ where: { id } });
    if (!campaign) throw new NotFoundException();
    if (campaign.brandId !== brandId) throw new ForbiddenException();

    const source = (input ?? {}) as Record<string, unknown>;
    const data: Record<string, unknown> = {};
    for (const field of CampaignsService.EDITABLE_FIELDS) {
      if (source[field] === undefined) continue;
      const isDate = field === 'startDate' || field === 'endDate' || field === 'applicationDeadline';
      const isMoney = field === 'budgetTotal';
      data[field] = isDate
        ? new Date(source[field] as string)
        : isMoney
          ? BigInt(source[field] as number)
          : source[field];
    }

    const nextStatus = data.status as CampaignStatus | undefined;
    if (
      nextStatus &&
      nextStatus !== campaign.status &&
      CampaignsService.TERMINAL_STATUSES.includes(nextStatus)
    ) {
      await this.assertSettled(id, nextStatus);
      await this.audit.record({
        userId: brandId,
        action: nextStatus === CampaignStatus.COMPLETED ? 'campaign.completed' : 'campaign.closed',
        resourceType: 'campaign',
        resourceId: id,
        changes: { before: { status: campaign.status }, after: { status: nextStatus } },
      });
    }

    return this.prisma.campaign.update({ where: { id }, data });
  }

  /** Statuses that say the deal is over, so nothing may still be owed. */
  private static readonly TERMINAL_STATUSES: CampaignStatus[] = [
    CampaignStatus.COMPLETED,
    CampaignStatus.CANCELLED,
    CampaignStatus.ARCHIVED,
  ];

  /**
   * A campaign cannot be declared over while it still owes money.
   *
   * `status` is a plain editable field, so a brand could set COMPLETED with a
   * funded escrow still holding the creator's money and an open dispute still
   * being reviewed. Nothing in the money path reads campaign status, so no
   * funds were lost — but the campaign then read as finished to both parties
   * and to every report, while a creator was still waiting to be paid. The
   * escrow becomes invisible in exactly the case where someone needs to find
   * it.
   */
  private async assertSettled(campaignId: string, next: CampaignStatus) {
    /**
     * An open checkout is unfinished business too.
     *
     * This checked FUNDED, PARTIAL_RELEASE and DISPUTED — money already held —
     * and ignored PENDING_PAYMENT. So a brand could close a campaign with a
     * checkout still open, and the funding webhook that arrived afterwards
     * would fund an escrow on a completed campaign: money held against a deal
     * the platform considers finished, with no milestone left to release it
     * against. Named separately because the fix is different — that one is
     * cancelled or paid, not released.
     */
    const unpaid = await this.prisma.escrow.count({
      where: { campaignId, status: EscrowStatus.PENDING_PAYMENT },
    });
    if (unpaid > 0) {
      throw new BadRequestException(
        `This campaign has ${unpaid} payment${unpaid === 1 ? '' : 's'} still waiting to complete — finish or abandon ${unpaid === 1 ? 'it' : 'them'} before marking the campaign ${next.toLowerCase()}`,
      );
    }

    const escrows = await this.prisma.escrow.findMany({
      where: {
        campaignId,
        status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE, EscrowStatus.DISPUTED] },
      },
      select: { id: true, amount: true, releasedAmount: true, creatorAmount: true },
    });
    if (escrows.length > 0) {
      const outstanding = escrows.reduce((sum, e) => sum + (e.creatorAmount - e.releasedAmount), 0n);
      throw new BadRequestException(
        `This campaign still holds ${fromMinor(outstanding)} in escrow — release or refund it before marking the campaign ${next.toLowerCase()}`,
      );
    }

    const openDispute = await this.prisma.dispute.findFirst({
      where: {
        escrow: { campaignId },
        status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.ESCALATED] },
      },
      select: { id: true },
    });
    if (openDispute) {
      throw new BadRequestException(
        `This campaign has an open dispute — it has to be resolved before the campaign can be marked ${next.toLowerCase()}`,
      );
    }
  }

  async apply(campaignId: string, creatorId: string, pitch: string, proposedRate?: number) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, status: true, maxCreators: true, acceptedCount: true },
    });
    // Without this the missing row surfaced as a foreign-key violation, i.e. a
    // 500 where the answer is plainly "no such campaign".
    if (!campaign) throw new NotFoundException('Campaign not found');

    // A draft, finished or cancelled campaign is not taking applications.
    const open: CampaignStatus[] = [CampaignStatus.ACTIVE, CampaignStatus.REVIEW];
    if (!open.includes(campaign.status)) {
      throw new BadRequestException('This campaign is not accepting applications');
    }

    if (campaign.acceptedCount >= campaign.maxCreators) {
      throw new BadRequestException('This campaign has filled all its creator slots');
    }

    // The (campaignId, creatorId) unique index already stops duplicates, but
    // it surfaced as a raw P2002 — a 500 for a case the creator should simply
    // be told about.
    const existing = await this.prisma.campaignApplication.findUnique({
      where: { campaignId_creatorId: { campaignId, creatorId } },
      select: { id: true },
    });
    if (existing) throw new BadRequestException('You have already applied to this campaign');

    const created = await this.prisma.campaignApplication.create({
      data: { campaignId, creatorId, pitch, proposedRate },
    });
    await this.audit.record({
      userId: creatorId,
      action: 'application.created',
      resourceType: 'application',
      resourceId: created.id,
      metadata: { campaignId },
    });

    // The brand is the one waiting on this, and nothing told them.
    const owner = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { brandId: true, title: true },
    });
    const applicant = await this.prisma.user.findUnique({
      where: { id: creatorId },
      select: { name: true },
    });
    if (owner) {
      await this.notifier.notify({
        userId: owner.brandId,
        key: `application.created:${created.id}`,
        type: NotificationType.APPLICATION,
        title: 'New application',
        body: `${applicant?.name ?? 'A creator'} applied to "${owner.title}". Open it to view their pitch and make an offer.`,
        data: { campaignId, applicationId: created.id },
      });
    }

    return created;
  }

  /**
   * A brand approaches a creator, rather than waiting to be applied to.
   *
   * Deliberately not a parallel "proposal" system. Everything a deal needs
   * already works from either direction — the application is the join between
   * a campaign and a creator and says nothing about who created it, the offer
   * carries its own author, accepting an offer already agrees the price and
   * claims a campaign slot. So an invitation is an application the brand
   * created, plus the first offer, and the whole existing lifecycle continues
   * unchanged from there.
   *
   * The single thing the model could not express is which side started it, and
   * that is one nullable column rather than a second deal system.
   */
  async invite(
    campaignId: string,
    brandId: string,
    input: { creatorId: string; message: string; amount: number },
    ctx: ActorContext = {},
  ) {
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      throw new BadRequestException('An offer must be a whole number of paise greater than zero');
    }
    if (!input.message?.trim()) {
      throw new BadRequestException('Say what you are proposing — a creator cannot judge a bare number');
    }

    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, brandId: true, title: true, status: true, maxCreators: true, acceptedCount: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');
    // Ownership from the session, never the body.
    if (campaign.brandId !== brandId) {
      throw new ForbiddenException('Only the brand running this campaign can invite creators to it');
    }

    const open: CampaignStatus[] = [CampaignStatus.ACTIVE, CampaignStatus.REVIEW];
    if (!open.includes(campaign.status)) {
      throw new BadRequestException('This campaign is not open — publish it before inviting creators');
    }
    if (campaign.acceptedCount >= campaign.maxCreators) {
      throw new BadRequestException('This campaign has no places left');
    }

    const creator = await this.prisma.user.findFirst({
      where: { id: input.creatorId, deletedAt: null },
      select: { id: true, role: true, name: true },
    });
    if (!creator) throw new NotFoundException('Creator not found');
    if (creator.role !== UserRole.CREATOR) {
      throw new BadRequestException('That account is not a creator');
    }
    if (creator.id === brandId) throw new BadRequestException('You cannot invite yourself');

    /**
     * The application and the first offer land together.
     *
     * An invitation with no offer is just an application the creator did not
     * make, which would sit in their list meaning nothing. The `(campaignId,
     * creatorId)` unique key is what stops a second invitation, so duplicate
     * protection is the database's rather than a check that races.
     */
    const invited = await this.prisma
      .$transaction(async (tx) => {
        const application = await tx.campaignApplication.create({
          data: {
            campaignId,
            creatorId: creator.id,
            invitedById: brandId,
            pitch: input.message.trim(),
            status: ApplicationStatus.NEGOTIATING,
          },
        });

        const offer = await tx.offer.create({
          data: {
            applicationId: application.id,
            proposedById: brandId,
            amount: BigInt(input.amount),
            message: input.message.trim(),
            status: 'PENDING',
          },
        });

        await this.audit.recordIn(tx, {
          userId: brandId,
          action: 'application.invited',
          resourceType: 'application',
          resourceId: application.id,
          metadata: { campaignId, creatorId: creator.id, amount: String(input.amount) },
          ...ctx,
        });

        return { application, offer };
      })
      .catch((e: unknown) => {
        // The unique key is the duplicate guard; this turns its raw P2002 into
        // the answer the brand needs.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new ConflictException('You have already approached this creator on this campaign');
        }
        throw e;
      });

    await this.notifier.notify({
      userId: creator.id,
      key: `application.invited:${invited.application.id}`,
      type: NotificationType.APPLICATION,
      title: 'A brand wants to work with you',
      body: `You have been invited to "${campaign.title}" with an offer of ${rupees(BigInt(input.amount))}. Open it to accept or counter.`,
      data: { campaignId, applicationId: invited.application.id, offerId: invited.offer.id },
    });

    return invited.application;
  }

  /**
   * The applications belonging to the caller, invitations included.
   *
   * A creator had no list of their own applications at all — the brand could
   * see who had applied and the creator could not see where they had. An
   * invitation is useless if it arrives somewhere nobody looks.
   */
  async myApplications(creatorId: string, cursor?: string, take?: number) {
    return this.prisma.campaignApplication.findMany({
      where: { creatorId },
      orderBy: { updatedAt: 'desc' },
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: {
        campaign: { select: { id: true, title: true, niche: true, budgetTotal: true } },
        invitedBy: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        offers: {
          where: { status: 'PENDING' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, amount: true, message: true, proposedById: true, expiresAt: true },
        },
      },
    });
  }

  /**
   * One application, to either party.
   *
   * Reading it as the brand is what marks it VIEWED — a real backend event
   * tied to a real read, rather than a status invented so the creator's screen
   * has something to show. Before this, a creator saw PENDING until it became
   * ACCEPTED or REJECTED, with no signal that anyone had even opened it.
   *
   * The write is conditional on PENDING so re-reading never walks the status
   * backwards from SHORTLISTED or NEGOTIATING.
   */
  async findApplication(id: string, userId: string) {
    const app = await this.prisma.campaignApplication.findUnique({
      where: { id },
      include: {
        campaign: { select: { id: true, brandId: true, title: true } },
        creator: { select: { id: true, name: true, handle: true, avatarUrl: true } },
      },
    });
    if (!app) throw new NotFoundException('Application not found');

    const isBrand = app.campaign.brandId === userId;
    if (!isBrand && app.creatorId !== userId) {
      throw new NotFoundException('Application not found');
    }

    if (isBrand && app.status === ApplicationStatus.PENDING) {
      const seen = await this.prisma.campaignApplication.updateMany({
        where: { id, status: ApplicationStatus.PENDING },
        data: { status: ApplicationStatus.VIEWED, reviewedAt: new Date() },
      });
      if (seen.count > 0) {
        await this.audit.record({
          userId,
          action: 'application.viewed',
          resourceType: 'application',
          resourceId: id,
        });
        return { ...app, status: ApplicationStatus.VIEWED };
      }
    }
    return app;
  }

  /**
   * Which statuses a brand may set by hand.
   *
   * VIEWED and NEGOTIATING are deliberately absent: both are consequences of
   * something actually happening — the brand opening the application, or an
   * offer being made — and a brand that could set them directly could tell a
   * creator it was negotiating when it was not.
   */
  private static readonly BRAND_SETTABLE: ApplicationStatus[] = [
    ApplicationStatus.SHORTLISTED,
    ApplicationStatus.ACCEPTED,
    ApplicationStatus.REJECTED,
  ];

  /**
   * The brand's private note on an applicant.
   *
   * `brandNotes` has been a column since the schema was written with nothing
   * reading or writing it. A brand working through twenty pitches has nowhere
   * to record "good fit, wrong price" — so by the time they reach the bottom of
   * the list they have forgotten the top of it, and the usual outcome is
   * accepting the first two and ghosting the rest.
   *
   * Private to the brand: `findById` only returns the full application list to
   * the campaign's owner, and a creator sees their own row without it.
   */
  async setApplicationNote(id: string, brandId: string, note: string) {
    const app = await this.prisma.campaignApplication.findUnique({
      where: { id },
      include: { campaign: { select: { brandId: true } } },
    });
    if (!app) throw new NotFoundException('Application not found');
    if (app.campaign.brandId !== brandId) throw new ForbiddenException();

    return this.prisma.campaignApplication.update({
      where: { id },
      data: { brandNotes: note.slice(0, 2000) },
      select: { id: true, brandNotes: true },
    });
  }

  async updateApplication(id: string, brandId: string, status: ApplicationStatus, reason?: string) {
    const app = await this.prisma.campaignApplication.findUnique({
      where: { id },
      include: { campaign: true },
    });
    if (!app) throw new NotFoundException();
    if (app.campaign.brandId !== brandId) throw new ForbiddenException();
    if (!CampaignsService.BRAND_SETTABLE.includes(status)) {
      throw new BadRequestException(`A brand cannot set an application to ${status}`);
    }
    if (app.status === status) return app;

    /**
     * `acceptedCount` has to move with the status.
     *
     * Nothing incremented it, so the slot limit enforced in `apply` —
     * `acceptedCount >= maxCreators` — compared against a number that was
     * always zero. A campaign with one slot could accept every applicant, and
     * the "3/1 creators" the cards render came from the same dead column.
     *
     * Counted in one transaction with a conditional guard, so two brands
     * clicking accept at the same moment cannot both pass the check.
     */
    const wasAccepted = app.status === ApplicationStatus.ACCEPTED;
    const nowAccepted = status === ApplicationStatus.ACCEPTED;

    /**
     * An acceptance with money behind it cannot be taken back.
     *
     * Rejecting an already-accepted creator gave the slot back and left the
     * escrow untouched — so a creator was "not on the campaign" while money was
     * held in their name. Every downstream rule then disagreed with itself:
     * campaign completion still counts the escrow, release still pays them, and
     * `readyToFund` refuses because the application is no longer ACCEPTED, so
     * nobody can move it forward or unwind it.
     *
     * Terminal escrows are fine to leave behind — a RELEASED or REFUNDED deal
     * is finished, and the acceptance is history rather than a live claim.
     */
    if (wasAccepted && !nowAccepted) {
      const liveEscrow = await this.prisma.escrow.findFirst({
        where: {
          campaignId: app.campaignId,
          creatorId: app.creatorId,
          status: {
            in: [
              EscrowStatus.PENDING_PAYMENT,
              EscrowStatus.FUNDED,
              EscrowStatus.PARTIAL_RELEASE,
              EscrowStatus.DISPUTED,
            ],
          },
        },
        select: { id: true, status: true },
      });
      if (liveEscrow) {
        throw new BadRequestException(
          liveEscrow.status === EscrowStatus.PENDING_PAYMENT
            ? 'There is a payment open for this creator — cancel or complete it before removing them'
            : 'Money is held in escrow for this creator — release or refund it before removing them',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      if (nowAccepted && !wasAccepted) {
        const claimed = await tx.campaign.updateMany({
          where: { id: app.campaignId, acceptedCount: { lt: app.campaign.maxCreators } },
          data: { acceptedCount: { increment: 1 } },
        });
        if (claimed.count === 0) {
          throw new BadRequestException('This campaign has no places left');
        }
      } else if (wasAccepted && !nowAccepted) {
        // Withdrawing an acceptance gives the slot back.
        await tx.campaign.update({
          where: { id: app.campaignId },
          data: { acceptedCount: { decrement: 1 } },
        });
      }

      /**
       * A rejection with a reason is a different product to a silent one.
       *
       * A creator who is turned down learns nothing, applies to the next thing
       * exactly as badly, and remembers the platform as the place that ignored
       * them. The reason is optional and stored on the application; it is the
       * brand's words, so it goes out with the notification rather than being
       * summarised.
       */
      const updated = await tx.campaignApplication.update({
        where: { id },
        data: {
          status,
          /**
           * The decision is stamped, not only the glance.
           *
           * `reviewedAt` was written in exactly one place — when a brand first
           * *opens* a pending application and it moves to VIEWED — and never
           * again. So the column recorded when somebody looked and nothing
           * recorded when they decided: eight ACCEPTED applications in the
           * development database, none of them with a `reviewedAt`.
           *
           * That made "how long does a brand wait for its first creator"
           * unanswerable, which is one of the three numbers a marketplace is
           * run on. Moving the stamp forward on a decision is safe because
           * nothing reads the earlier meaning — the only reader anywhere is
           * the metric that needed this.
           */
          reviewedAt: new Date(),
          ...(status === ApplicationStatus.REJECTED && reason?.trim()
            ? { rejectionReason: reason.trim().slice(0, 500) }
            : {}),
        },
      });
      await this.audit.recordIn(tx, {
        userId: brandId,
        action: `application.${status.toLowerCase()}`,
        resourceType: 'application',
        resourceId: id,
        changes: { before: { status: app.status }, after: { status } },
      });
      return updated;
    }).then(async (updated) => {
      /**
       * Being shortlisted or turned down is news.
       *
       * Only acceptance notified, so a creator who was rejected heard nothing
       * and one who was shortlisted heard nothing — which trains people to
       * keep opening the app to check, and teaches them that most applications
       * simply vanish. Outside the transaction because a notification failing
       * must not roll back a decision the brand has made.
       */
      const message =
        status === ApplicationStatus.SHORTLISTED
          ? {
              title: 'You have been shortlisted',
              body: `${app.campaign.title} — the brand is considering you. They may send an offer next.`,
            }
          : status === ApplicationStatus.REJECTED
            ? {
                title: 'Not taken forward',
                body: reason?.trim()
                  ? `${app.campaign.title}: ${reason.trim()}`
                  : `${app.campaign.title} has gone with someone else this time.`,
              }
            : null;

      if (message) {
        await this.notifier.notify({
          userId: app.creatorId,
          key: `application.${status.toLowerCase()}:${id}`,
          type: NotificationType.APPLICATION,
          ...message,
          data: { applicationId: id, campaignId: app.campaignId },
        });
      }
      return updated;
    });
  }

  async addMilestone(campaignId: string, brandId: string, data: {
    title: string;
    description?: string;
    amount?: number;
    dueDate?: string | Date;
  }) {
    const campaign = await this.prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign) throw new NotFoundException();
    if (campaign.brandId !== brandId) throw new ForbiddenException();

    const amount = data.amount ?? 0;
    if (!Number.isInteger(amount) || amount < 0) {
      throw new BadRequestException('Milestone amount must be a whole number of paise');
    }

    /**
     * The milestones have to add up to the campaign.
     *
     * Nothing checked this, so a ₹50,000 campaign could carry ₹500,000 of
     * milestones. The escrow would fund the real number and the brand would
     * still owe the difference on paper — two answers to "what is this deal
     * worth", and the creator was the one reading the wrong one.
     */
    const existing = await this.prisma.milestone.aggregate({
      where: { campaignId },
      _sum: { amount: true },
    });
    const allocated = (existing._sum.amount ?? 0n) + BigInt(amount);
    if (allocated > campaign.budgetTotal) {
      const left = campaign.budgetTotal - (existing._sum.amount ?? 0n);
      throw new BadRequestException(
        left > 0n
          ? `Only ${fromMinor(left)} of this campaign's budget is unallocated`
          : "This campaign's budget is fully allocated to milestones already",
      );
    }

    return this.prisma.milestone.create({
      data: {
        campaignId,
        title: data.title,
        description: data.description,
        amount,
        dueDate: data.dueDate ? new Date(data.dueDate) : undefined,
      },
    });
  }

  /**
   * Run the same brief again.
   *
   * A brand running a campaign monthly retyped the whole brief every month —
   * deliverables, dos and donts, requirements, platforms — all of it sitting on
   * the campaign that just finished.
   *
   * What carries over and what does not is decided in `duplicate.ts` rather
   * than here, because the interesting part is the list: spreading the row
   * would copy `budgetSpent` and `acceptedCount`, and a brand-new campaign
   * showing money already spent against creators who have never heard of it is
   * worse than no duplicate button at all.
   */
  async duplicate(id: string, brandId: string) {
    const source = await this.prisma.campaign.findUnique({ where: { id } });
    // The same refusal for someone else's campaign as for one that does not
    // exist: a brand should not learn which ids are real by probing.
    if (!source || source.brandId !== brandId) throw new NotFoundException('Campaign not found');

    const [owner, siblings] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: brandId }, select: { orgId: true } }),
      // Only this brand's titles, and only the ones that could collide.
      this.prisma.campaign.findMany({
        where: { brandId, title: { startsWith: source.title.replace(/\s*\(copy(?: \d+)?\)\s*$/i, '').trim() } },
        select: { title: true },
      }),
    ]);

    return this.prisma.campaign.create({
      data: duplicateData(source as unknown as Record<string, unknown>, {
        brandId,
        // Read from the person duplicating, not copied: they may have joined
        // or left an organisation since the original was created.
        orgId: owner?.orgId ?? null,
        title: copyTitle(source.title, siblings.map((c) => c.title)),
      }),
    });
  }
}
