import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { OfferStatus } from '@prisma/client';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../common/prisma.service';
import { RolesGuard } from '../auth/roles.guard';
import { clampTake } from '../common/pagination';
import { rupees } from '../common/money';

/**
 * The negotiation history, under the name the app uses for it.
 *
 * There is one negotiation object in this product and it is `Offer`: proposed,
 * countered, accepted, rejected, withdrawn, expired, with the concurrency and
 * the tests to match. "Proposal" is the same thing said differently on one
 * screen, and this controller existed only to return a hardcoded empty list
 * while telling Swagger it "returns active, sent, and received pitches".
 *
 * The screen reading it falls back to three invented deals whenever the list
 * comes back empty — which was always — so a documented lie here became
 * fabricated deals in front of a user.
 *
 * Unifying the two names properly is a rename across the UI and belongs with
 * whoever owns that screen. What this does is stop the path lying: it answers
 * with the caller's real offers, in the shape the screen already expects.
 */
@ApiTags('proposals')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('proposals')
export class ProposalsController {
  constructor(private prisma: PrismaService) {}

  /**
   * `OfferStatus` in the words the screen renders.
   *
   * Withdrawn reads as declined rather than getting a state of its own: from
   * the other side of the table an offer taken off it and an offer refused end
   * the same way, and inventing a sixth chip the screen has no colour for would
   * render an unstyled badge.
   */
  private static readonly STATUS: Record<OfferStatus, string> = {
    [OfferStatus.PENDING]: 'sent',
    [OfferStatus.ACCEPTED]: 'accepted',
    [OfferStatus.REJECTED]: 'declined',
    [OfferStatus.WITHDRAWN]: 'declined',
    [OfferStatus.COUNTERED]: 'negotiating',
    [OfferStatus.EXPIRED]: 'expired',
  };

  @Get()
  @ApiOperation({ summary: 'Offers this account has sent or received' })
  async getProposals(
    @Req() req: any,
    @Query('cursor') cursor?: string,
    @Query('take') take?: string,
  ) {
    const userId = req.user.id as string;
    const limit = clampTake(take ? Number(take) : undefined);

    /*
     * Either side of the table. An offer belongs to an application, which has a
     * creator and a campaign with a brand — so the caller is a party if they
     * are either, and nobody else can see it. Scoped here rather than filtering
     * afterwards, so a wrong filter cannot leak a page of somebody else's
     * negotiations.
     */
    const rows = await this.prisma.offer.findMany({
      where: {
        application: {
          OR: [{ creatorId: userId }, { campaign: { brandId: userId } }],
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: {
        id: true,
        amount: true,
        status: true,
        createdAt: true,
        deliverables: true,
        deadline: true,
        proposedById: true,
        application: {
          select: {
            creator: { select: { name: true } },
            campaign: { select: { title: true, brand: { select: { name: true } } } },
          },
        },
      },
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    return {
      proposals: page.map((o) => ({
        id: o.id,
        campaign: o.application.campaign.title,
        brand: o.application.campaign.brand.name,
        creator: o.application.creator.name,
        // A string, because that is what the screen renders — and carrying the
        // currency, so nobody has to guess whether it is rupees or paise.
        amount: rupees(o.amount),
        status: ProposalsController.STATUS[o.status],
        date: o.createdAt.toISOString(),
        deliverables: o.deliverables,
        deadline: o.deadline ? o.deadline.toISOString() : '',
        /*
         * Whether the caller is the one who proposed it.
         *
         * The two sides can do different things with an offer: the proposer may
         * withdraw it, the other party may accept or reject — and the server
         * refuses anyone accepting their own. Without this the screen has to
         * offer every action to everyone and let the refusals sort it out,
         * which is a worse way to find out.
         */
        mine: o.proposedById === userId,
      })),
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }
}
