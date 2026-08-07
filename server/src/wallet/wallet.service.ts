import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { StripeService } from './stripe.service';
import { TransactionType, TransactionStatus, EscrowStatus } from '@prisma/client';

@Injectable()
export class WalletService {
  constructor(
    private prisma: PrismaService,
    private stripe: StripeService,
  ) {}

  /** Get wallet balance for a user. */
  async getBalance(userId: string) {
    // Get or create wallet
    const wallet = await this.prisma.wallet.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });

    const pending = await this.prisma.transaction.aggregate({
      where: { userId, status: TransactionStatus.PENDING },
      _sum: { netAmount: true },
    });

    const escrowTotal = await this.prisma.escrow.aggregate({
      where: {
        brandId: userId,
        status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] },
      },
      _sum: { amount: true, creatorAmount: true },
    });

    return {
      available: wallet.balance,
      pending: pending._sum.netAmount || 0,
      escrow: (escrowTotal._sum.amount || 0) - (escrowTotal._sum.creatorAmount || 0),
      totalEarned: wallet.totalEarned,
      totalWithdrawn: wallet.totalWithdrawn,
    };
  }

  /** Get transaction history for a user. */
  async getTransactions(userId: string, page = 1, limit = 20) {
    const [transactions, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.transaction.count({ where: { userId } }),
    ]);

    return { transactions, total, page, totalPages: Math.ceil(total / limit) };
  }

  /** Fund a campaign escrow. */
  async fundEscrow(campaignId: string, brandUserId: string, creatorUserId: string, amount: number) {
    const platformFee = Math.round(amount * 0.05);
    const creatorAmount = amount - platformFee;

    // Create Stripe PaymentIntent
    const paymentIntent = await this.stripe.createPaymentIntent(amount, 'usd', {
      campaignId,
      userId: brandUserId,
      type: 'escrow',
    });

    // Get or create wallets
    const brandWallet = await this.prisma.wallet.upsert({
      where: { userId: brandUserId },
      create: { userId: brandUserId },
      update: {},
    });

    // Create escrow record
    const escrow = await this.prisma.escrow.create({
      data: {
        campaignId,
        brandId: brandUserId,
        creatorId: creatorUserId,
        amount,
        platformFee,
        creatorAmount,
        status: EscrowStatus.FUNDED,
      },
    });

    // Create transaction record
    await this.prisma.transaction.create({
      data: {
        userId: brandUserId,
        walletId: brandWallet.id,
        type: TransactionType.ESCROW_FUND,
        status: TransactionStatus.COMPLETED,
        amount: -amount,
        fee: 0,
        netAmount: -amount,
        description: `Escrow funded for campaign`,
        referenceType: 'escrow',
        referenceId: escrow.id,
      },
    });

    return { escrow, clientSecret: paymentIntent.client_secret };
  }

  /** Release escrow to creator (milestone completion). */
  async releaseEscrow(escrowId: string, creatorUserId: string, amount: number) {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      include: { campaign: true },
    });
    if (!escrow) throw new Error('Escrow not found');

    const platformFee = Math.round(amount * 0.05);
    const creatorPayout = amount - platformFee;

    // Get or create creator wallet
    const creatorWallet = await this.prisma.wallet.upsert({
      where: { userId: creatorUserId },
      create: { userId: creatorUserId },
      update: {},
    });

    await this.prisma.$transaction([
      // Update escrow
      this.prisma.escrow.update({
        where: { id: escrowId },
        data: {
          status: creatorPayout >= escrow.creatorAmount
            ? EscrowStatus.RELEASED
            : EscrowStatus.PARTIAL_RELEASE,
          releasedAt: creatorPayout >= escrow.creatorAmount ? new Date() : undefined,
        },
      }),
      // Creator credit
      this.prisma.transaction.create({
        data: {
          userId: creatorUserId,
          walletId: creatorWallet.id,
          type: TransactionType.ESCROW_RELEASE,
          status: TransactionStatus.COMPLETED,
          amount: creatorPayout,
          fee: platformFee,
          netAmount: creatorPayout,
          description: `Escrow release for campaign`,
          referenceType: 'escrow',
          referenceId: escrowId,
        },
      }),
      // Update wallet balance
      this.prisma.wallet.update({
        where: { id: creatorWallet.id },
        data: {
          balance: { increment: creatorPayout },
          totalEarned: { increment: creatorPayout },
        },
      }),
    ]);

    return { released: creatorPayout / 100, fee: platformFee / 100 };
  }

  /** Creator requests payout to their bank. */
  async requestPayout(userId: string, amount: number) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new Error('Wallet not found');
    if (!wallet.stripeAccountId) throw new Error('Stripe account not connected');

    const transfer = await this.stripe.createTransfer(amount, wallet.stripeAccountId, `Payout to user`);

    await this.prisma.$transaction([
      this.prisma.transaction.create({
        data: {
          userId,
          walletId: wallet.id,
          type: TransactionType.PAYOUT,
          status: TransactionStatus.COMPLETED,
          amount: -amount,
          fee: 0,
          netAmount: -amount,
          description: `Payout to bank account`,
          provider: 'STRIPE',
          providerTxId: transfer.id,
        },
      }),
      this.prisma.wallet.update({
        where: { id: wallet.id },
        data: {
          balance: { decrement: amount },
          totalWithdrawn: { increment: amount },
        },
      }),
    ]);

    return { transferId: transfer.id, amount: amount / 100 };
  }
}
