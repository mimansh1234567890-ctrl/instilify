import { Injectable } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';

/**
 * What an agency can see across the work it runs.
 *
 * ── What this replaced ─────────────────────────────────────────────────
 *
 * Every method here returned hardcoded data: ₹14,50,000 of spend, campaigns for
 * Nike India and L'Oréal Paris, a roster of three creators who do not exist, and
 * an invoice ledger totalling ₹28,40,000. The `userId` argument was accepted and
 * never read, so every agency in the world was shown the same numbers — and the
 * four screens rendering them were not gated, so those numbers reached people as
 * their own business.
 *
 * ── The rule everything here follows ───────────────────────────────────
 *
 * Scoped to the organisation, derived from rows, and empty when there is
 * nothing. A new agency sees zeros and empty lists, which is the truth about a
 * new agency. Nothing is inferred and nothing is filled in.
 *
 * Money is BigInt paise stringified, matching the rest of the server. The old
 * code returned display strings like '₹14,50,000', which cannot be summed,
 * compared or converted, and hide the currency they assume.
 */
@Injectable()
export class AgencyService {
  constructor(private prisma: PrismaService) {}

  /** The user ids in this organisation, which is what most of these are scoped by. */
  private async memberIds(orgId: string): Promise<string[]> {
    const members = await this.prisma.orgMember.findMany({
      where: { orgId },
      select: { userId: true },
    });
    return members.map((m) => m.userId);
  }

  private static readonly LIVE_CAMPAIGNS = ['ACTIVE', 'PAUSED', 'REVIEW'] as const;

  async getDashboard(orgId: string) {
    const memberIds = await this.memberIds(orgId);

    const [campaigns, liveCampaigns, roster, pendingDeliverables] = await Promise.all([
      /**
       * Summed by the database, not by this process.
       *
       * This fetched every campaign the organisation had ever run and added
       * the columns up in a for-loop — thousands of rows crossing the wire to
       * produce two numbers, and growing with the agency's whole history
       * rather than with anything on the screen.
       */
      this.prisma.campaign.aggregate({
        where: { orgId },
        _sum: { budgetTotal: true, budgetSpent: true },
        _count: true,
      }),
      this.prisma.campaign.count({
        where: { orgId, status: { in: AgencyService.LIVE_CAMPAIGNS as never } },
      }),
      this.prisma.representation.count({
        where: {
          agentId: { in: memberIds },
          status: 'ACTIVE',
          approvedByPrincipalAt: { not: null },
        },
      }),
      // Reached through the milestone, which is what carries the campaign.
      this.prisma.milestoneDeliverable.count({
        where: { status: 'SUBMITTED', milestone: { campaign: { orgId } } },
      }),
    ]);

    // `_sum` is null when there are no rows, which is zero rather than unknown.
    const committed = campaigns._sum.budgetTotal ?? 0n;
    const spent = campaigns._sum.budgetSpent ?? 0n;

    return {
      overview: {
        // Two different questions, so two numbers rather than one labelled
        // ambiguously: what has been promised, and what has actually moved.
        budgetCommitted: committed.toString(),
        budgetSpent: spent.toString(),
        campaignsTotal: campaigns._count,
        campaignsLive: liveCampaigns,
        rosterSize: roster,
        deliverablesAwaitingReview: pendingDeliverables,
      },
      /**
       * Said outright rather than left for the reader to assume.
       *
       * These are the agency's own campaigns. A creator this agency represents
       * who is booked directly by a brand is not counted here, because nothing
       * in the data ties that work to the agency.
       */
      scope: 'Campaigns run by this organisation. Currency is paise.',
    };
  }

  /**
   * The brands this agency runs campaigns for.
   *
   * Derived from campaigns rather than from a client list, because there is no
   * client list — an agency's relationship with a brand exists in this product
   * only as the work between them.
   */
  async getClients(orgId: string) {
    const campaigns = await this.prisma.campaign.findMany({
      where: { orgId },
      select: {
        brandId: true,
        status: true,
        budgetTotal: true,
        brand: {
          select: {
            id: true, name: true, handle: true, avatarUrl: true,
            brandProfile: { select: { companyName: true, industry: true } },
          },
        },
      },
    });

    const byBrand = new Map<string, {
      id: string; name: string; handle: string | null; avatarUrl: string | null;
      companyName: string | null; industry: string | null;
      campaignsTotal: number; campaignsLive: number; budgetCommitted: bigint;
    }>();

    for (const campaign of campaigns) {
      const existing = byBrand.get(campaign.brandId) ?? {
        id: campaign.brand.id,
        name: campaign.brand.name,
        handle: campaign.brand.handle,
        avatarUrl: campaign.brand.avatarUrl,
        companyName: campaign.brand.brandProfile?.companyName ?? null,
        industry: campaign.brand.brandProfile?.industry ?? null,
        campaignsTotal: 0,
        campaignsLive: 0,
        budgetCommitted: 0n,
      };

      existing.campaignsTotal += 1;
      if ((AgencyService.LIVE_CAMPAIGNS as readonly string[]).includes(campaign.status)) {
        existing.campaignsLive += 1;
      }
      existing.budgetCommitted += campaign.budgetTotal;
      byBrand.set(campaign.brandId, existing);
    }

    return [...byBrand.values()]
      .map((b) => ({ ...b, budgetCommitted: b.budgetCommitted.toString() }))
      .sort((a, b) => b.campaignsLive - a.campaignsLive || b.campaignsTotal - a.campaignsTotal);
  }

  /**
   * The creators this agency actually represents.
   *
   * `Representation` is the only thing in the schema that records that a
   * creator agreed to be represented, and `approvedByPrincipalAt` is the part
   * that matters: delegation is the creator's to grant, never the agency's to
   * assume. Rows without it are pending, not roster.
   */
  async getRoster(orgId: string) {
    const memberIds = await this.memberIds(orgId);

    const rows = await this.prisma.representation.findMany({
      where: { agentId: { in: memberIds } },
      select: {
        id: true, status: true, scope: true, validFrom: true, validUntil: true,
        approvedByPrincipalAt: true,
        agent: { select: { id: true, name: true } },
        principal: {
          select: {
            id: true, name: true, handle: true, avatarUrl: true,
            creatorProfile: { select: { niche: true, category: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      // A roster is small in practice and unbounded in the schema; a ceiling
      // here costs nothing and stops one pathological org from timing out the
      // request.
      take: 500,
    });

    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      // Surfaced as its own field: a row can be ACTIVE in status and still be
      // waiting on the creator, and those must not look alike on a screen.
      approvedByCreator: r.approvedByPrincipalAt !== null,
      scope: r.scope,
      validFrom: r.validFrom,
      validUntil: r.validUntil,
      managedBy: r.agent,
      creator: {
        id: r.principal.id,
        name: r.principal.name,
        handle: r.principal.handle,
        avatarUrl: r.principal.avatarUrl,
        niche: r.principal.creatorProfile?.niche ?? null,
        category: r.principal.creatorProfile?.category ?? null,
      },
    }));
  }

  /**
   * Invoices anyone in this organisation has raised or received.
   *
   * `Invoice` has no `orgId`, so membership is the only link between an agency
   * and its billing. That is stated in the response rather than papered over:
   * an invoice a member raised before joining is included, because nothing in
   * the data says otherwise.
   */
  async getBilling(orgId: string) {
    const memberIds = await this.memberIds(orgId);

    const invoices = await this.prisma.invoice.findMany({
      where: { OR: [{ fromUserId: { in: memberIds } }, { toUserId: { in: memberIds } }] },
      select: {
        id: true, number: true, status: true, total: true, currency: true,
        dueDate: true, paidAt: true, createdAt: true,
        fromUserId: true, toUserId: true,
        fromUser: { select: { id: true, name: true } },
        toUser: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    let receivable = 0n;
    let billed = 0n;
    for (const invoice of invoices) {
      // Only what this organisation is owed, never what it owes: summing both
      // into one "outstanding" figure would net a debt against an asset.
      if (memberIds.includes(invoice.fromUserId)) {
        billed += invoice.total;
        if (invoice.status !== 'PAID' && invoice.status !== 'CANCELLED') {
          receivable += invoice.total;
        }
      }
    }

    return {
      totalBilled: billed.toString(),
      outstandingReceivable: receivable.toString(),
      invoices: invoices.map((i) => ({
        ...i,
        total: i.total.toString(),
        direction: memberIds.includes(i.fromUserId) ? 'outgoing' : 'incoming',
      })),
      scope:
        'Invoices raised or received by members of this organisation. Currency is paise. ' +
        'Totals count only invoices this organisation raised.',
    };
  }
}
