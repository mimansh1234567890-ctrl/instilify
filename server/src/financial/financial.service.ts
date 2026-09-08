import { Injectable } from '@nestjs/common';
import {
  EscrowStatus,
  LedgerAccountType,
  MilestoneStatus,
  TransactionStatus,
  UserRole,
} from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { LedgerService } from '../ledger/ledger.service';

/**
 * One place where the money is.
 *
 * Wallet, payouts, escrow and "financial" were four separate screens, each
 * computing its own version of what a user is owed. Four answers to one
 * question is how a support conversation becomes unwinnable — the creator is
 * reading one number, support is reading another, and both are in the product.
 *
 * So this is a **read model and nothing else**. It creates no tables, caches no
 * totals, and derives every figure from the ledger or from the rows the ledger
 * was posted against. The instruction not to duplicate financial truth in
 * UI-specific tables is the whole design: if this file disappeared, no money
 * information would be lost, because it owns none of it.
 *
 * Every amount is paise.
 */

@Injectable()
export class FinancialService {
  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
  ) {}

  async overview(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return user?.role === UserRole.BRAND ? this.forBrand(userId) : this.forCreator(userId);
  }

  /**
   * What a creator has, what is coming, and what has already gone.
   *
   * `available` is the ledger balance — the same number `postIfSufficient`
   * checks a payout against — so what the screen shows and what the payout
   * allows cannot disagree.
   */
  private async forCreator(userId: string) {
    const [available, escrows, withdrawals, wallet, recent] = await Promise.all([
      this.ledger.availableBalance(userId),
      this.prisma.escrow.findMany({
        where: {
          creatorId: userId,
          status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE, EscrowStatus.DISPUTED] },
        },
        select: {
          id: true,
          status: true,
          creatorAmount: true,
          releasedAmount: true,
          campaign: { select: { id: true, title: true } },
        },
      }),
      this.prisma.withdrawal.findMany({
        where: { userId },
        orderBy: { requestedAt: 'desc' },
        take: 20,
        select: { id: true, amount: true, status: true, requestedAt: true, failedReason: true },
      }),
      this.prisma.wallet.findUnique({
        where: { userId },
        select: { totalEarned: true, payoutOnboarded: true },
      }),
      this.prisma.transaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          type: true,
          status: true,
          amount: true,
          fee: true,
          description: true,
          createdAt: true,
        },
      }),
    ]);

    // Held for this creator but not yet theirs to spend. Kept separate from
    // `available` on purpose: showing them as one number is how a creator ends
    // up believing they can withdraw money that is still in escrow.
    const inEscrow = escrows.reduce((sum, e) => sum + (e.creatorAmount - e.releasedAmount), 0n);
    const processing = withdrawals
      .filter(
        (w) => w.status === TransactionStatus.PENDING || w.status === TransactionStatus.PROCESSING,
      )
      .reduce((sum, w) => sum + w.amount, 0n);

    return {
      role: 'CREATOR',
      available,
      inEscrow,
      processing,
      lifetimeEarnings: wallet?.totalEarned ?? 0n,
      payoutReady: wallet?.payoutOnboarded ?? false,
      escrows: escrows.map((e) => ({
        escrowId: e.id,
        campaign: e.campaign,
        status: e.status,
        outstanding: e.creatorAmount - e.releasedAmount,
      })),
      withdrawals,
      transactions: recent,
      /** Proof the figures above come from the same place the money does. */
      reconciliation: await this.reconciliation(userId),
    };
  }

  /**
   * What a brand has committed, and what it still owes.
   *
   * `upcomingObligations` is the number a brand actually needs: work that has
   * been approved but not yet paid for. Nothing surfaced it before, so the only
   * way to know what you owed was to open every milestone.
   */
  private async forBrand(userId: string) {
    const [escrows, campaigns, invoices, recent] = await Promise.all([
      this.prisma.escrow.findMany({
        where: { brandId: userId },
        select: {
          id: true,
          status: true,
          amount: true,
          creatorAmount: true,
          releasedAmount: true,
          platformFee: true,
          campaign: { select: { id: true, title: true } },
          creator: { select: { id: true, name: true, handle: true } },
        },
      }),
      this.prisma.campaign.findMany({
        where: { brandId: userId },
        select: { id: true, title: true, status: true, budgetTotal: true },
      }),
      this.prisma.invoice.findMany({
        // Invoices this brand has to pay, not ones it issued.
        where: { toUserId: userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, number: true, total: true, status: true, createdAt: true },
      }),
      this.prisma.transaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          type: true,
          status: true,
          amount: true,
          fee: true,
          description: true,
          createdAt: true,
        },
      }),
    ]);

    const live = escrows.filter(
      (e) =>
        e.status === EscrowStatus.FUNDED ||
        e.status === EscrowStatus.PARTIAL_RELEASE ||
        e.status === EscrowStatus.DISPUTED,
    );

    // Approved work this brand has not yet released money for.
    const approvedUnpaid = await this.prisma.milestone.aggregate({
      where: { campaign: { brandId: userId }, status: MilestoneStatus.APPROVED },
      _sum: { amount: true },
    });

    return {
      role: 'BRAND',
      totalSpent: escrows
        .filter((e) => e.status === EscrowStatus.RELEASED)
        .reduce((sum, e) => sum + e.amount, 0n),
      /**
       * What the **brand** still has locked up, which is the gross.
       *
       * Summed on `creatorAmount`, this answered a creator's question on a
       * brand's screen: it reported the money earmarked for the payee and left
       * out everything withheld from it. `getBalance` next door has always
       * answered `amount − releasedAmount` for the same field, so the product
       * showed a brand two different "in escrow" figures depending on which
       * screen they opened — and the gap, once GST and TDS joined the platform
       * fee inside `amount`, grew to every withholding on the deal.
       *
       * The brand paid the gross and cannot spend any of it until the deal
       * settles, so the gross less what has been paid out is the honest answer.
       * The creator branch above keeps `creatorAmount`, which is the honest
       * answer to their different question.
       */
      heldInEscrow: live.reduce((sum, e) => sum + (e.amount - e.releasedAmount), 0n),
      upcomingObligations: approvedUnpaid._sum.amount ?? 0n,
      platformFees: escrows
        .filter((e) => e.status === EscrowStatus.RELEASED)
        .reduce((sum, e) => sum + e.platformFee, 0n),
      campaigns,
      escrows: live.map((e) => ({
        escrowId: e.id,
        campaign: e.campaign,
        creator: e.creator,
        status: e.status,
        // Per-escrow counterpart of `heldInEscrow`, and the same reasoning:
        // this is a row on the brand's screen, so it is the brand's money.
        outstanding: e.amount - e.releasedAmount,
      })),
      invoices,
      transactions: recent,
      reconciliation: await this.reconciliation(userId),
    };
  }

  /**
   * The ledger's own view of this user, beside the figures above.
   *
   * Included in the response rather than hidden in a health check: if these
   * ever disagree with the derived numbers, the discrepancy should be visible
   * where someone is looking at the money, not buried in a dashboard nobody
   * opens.
   */
  private async reconciliation(userId: string) {
    const accounts = await this.prisma.ledgerAccount.findMany({
      where: {
        userId,
        type: { in: [LedgerAccountType.USER_AVAILABLE, LedgerAccountType.USER_PENDING] },
      },
      select: { id: true, type: true },
    });
    const balances = await Promise.all(
      accounts.map(async (a) => ({ type: a.type, balance: await this.ledger.balanceOf(a.id) })),
    );
    return { ledgerAccounts: balances };
  }
}
