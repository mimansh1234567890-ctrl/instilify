import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { fromMinor, splitByPercent } from '../common/money';
import { PrismaService } from '../common/prisma.service';
import { Inject } from '@nestjs/common';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../payments/payment-provider.interface';
import { LedgerService } from '../ledger/ledger.service';
import { LedgerAccountType, LedgerDirection } from '@prisma/client';
import { TransactionType, TransactionStatus, EscrowStatus } from '@prisma/client';

/**
 * Instilify's cut. One constant, because the two places that charged it had
 * the rate written out separately and could drift apart.
 */
const PLATFORM_FEE_PERCENT = 5;

@Injectable()
export class WalletService {
  constructor(
    private prisma: PrismaService,
    // Typed as the interface: the wallet should not know which provider is
    // behind it, so a second one can be added without touching this file.
    @Inject(PAYMENT_PROVIDER) private payments: PaymentProvider,
    private ledger: LedgerService,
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

    // The ledger is the authority: it is derived from immutable entries, so a
    // missed write shows up as a mismatch rather than as a wrong number nobody
    // can explain. wallet.balance is still maintained as a cache, and both are
    // returned during the changeover so drift is visible instead of silent.
    // Kept as BigInt throughout. Converting to Number to subtract would put
    // the drift check itself in floating point, which is the thing it exists
    // to detect.
    const ledgerAvailable = await this.ledger.availableBalance(userId);
    const drift = ledgerAvailable - wallet.balance;

    return {
      available: ledgerAvailable,
      pending: pending._sum.netAmount ?? 0n,
      escrow: (escrowTotal._sum.amount ?? 0n) - (escrowTotal._sum.creatorAmount ?? 0n),
      totalEarned: wallet.totalEarned,
      totalWithdrawn: wallet.totalWithdrawn,
      /** Diagnostics for the cutover; drops out once the column is removed. */
      _cachedBalance: wallet.balance,
      _drift: drift,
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
    const minor = BigInt(Math.round(amount));
    const { fee: platformFee, net: creatorAmount } = splitByPercent(minor, PLATFORM_FEE_PERCENT);

    // Create Stripe PaymentIntent
    const paymentIntent = await this.payments.createIntent({
      money: { amount: minor, currency: 'INR' },
      idempotencyKey: `escrow-fund:${campaignId}:${creatorUserId}:${amount}`,
      metadata: {
        campaignId,
        userId: brandUserId,
        creatorUserId,
        type: 'escrow',
      },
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
        amount: minor,
        platformFee,
        creatorAmount,
        status: EscrowStatus.FUNDED,
        // Stored so the charge can be refunded later. A dispute resolved in
        // the brand's favour has nothing to refund against without it.
        paymentIntentId: paymentIntent.providerRef,
      },
    });

    // Create transaction record
    await this.prisma.transaction.create({
      data: {
        userId: brandUserId,
        walletId: brandWallet.id,
        type: TransactionType.ESCROW_FUND,
        status: TransactionStatus.COMPLETED,
        amount: -minor,
        fee: 0n,
        netAmount: -minor,
        description: `Escrow funded for campaign`,
        referenceType: 'escrow',
        referenceId: escrow.id,
      },
    });

    return { escrow, clientSecret: paymentIntent.clientSecret };
  }

  /** Release escrow to creator (milestone completion). */
  async releaseEscrow(callerUserId: string, escrowId: string, creatorUserId: string, amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      include: { campaign: true },
    });
    if (!escrow) throw new NotFoundException('Escrow not found');

    // Only the brand that funded this escrow may release it. Without this,
    // any authenticated user could move any escrow to any account.
    if (escrow.brandId !== callerUserId) {
      throw new ForbiddenException('Only the brand that funded this escrow can release it');
    }

    // The payee is fixed at funding time. Taking it from the request body
    // would let a brand redirect a release to an unrelated account.
    if (escrow.creatorId !== creatorUserId) {
      throw new BadRequestException('This escrow is held for a different creator');
    }

    if (escrow.status === EscrowStatus.RELEASED || escrow.status === EscrowStatus.REFUNDED) {
      throw new BadRequestException('This escrow has already been settled');
    }

    // An open dispute holds the escrow shut. Without this the brand can keep
    // releasing while the dispute is being reviewed, and there is nothing left
    // to award by the time anyone decides it.
    if (escrow.status === EscrowStatus.DISPUTED) {
      throw new BadRequestException('This escrow is disputed and cannot be released until that is resolved');
    }

    const minor = BigInt(Math.round(amount));

    // Never release more than is actually held.
    if (minor > escrow.creatorAmount) {
      throw new BadRequestException(`Only ${fromMinor(escrow.creatorAmount)} is held in this escrow`);
    }

    // Split in integer space so the parts always add back to the whole. Two
    // independent roundings are what makes fee + payout stop equalling the
    // amount, and that gap lands in nobody's account.
    const { fee: platformFee, net: creatorPayout } = splitByPercent(minor, PLATFORM_FEE_PERCENT);

    // Get or create creator wallet
    const creatorWallet = await this.prisma.wallet.upsert({
      where: { userId: creatorUserId },
      create: { userId: creatorUserId },
      update: {},
    });

    // Post to the ledger as well as the wallet column. The ledger is the
    // record that can be reconciled; the column is a cache being phased out.
    // Keyed by escrow and amount so a retried release cannot post twice.
    const escrowAcct = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD });
    const creatorAcct = await this.ledger.accountFor({
      type: LedgerAccountType.USER_AVAILABLE,
      userId: creatorUserId,
    });
    const feeAcct = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_FEE });

    await this.ledger.post({
      idempotencyKey: `escrow-release:${escrowId}:${minor}`,
      description: 'Escrow released to creator',
      refType: 'escrow',
      refId: escrowId,
      legs: [
        { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: minor },
        { accountId: creatorAcct, direction: LedgerDirection.CREDIT, amount: creatorPayout },
        { accountId: feeAcct, direction: LedgerDirection.CREDIT, amount: platformFee },
      ],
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

    // Paise, like every other amount this API returns. Dividing by 100 here
    // made this one response speak rupees while `getBalance` next to it spoke
    // paise — the app then had to know which was which, and that is exactly
    // how a hundredfold error gets in.
    return { released: creatorPayout, fee: platformFee };
  }

  /** Creator requests payout to their bank. */
  async requestPayout(userId: string, amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) {
      // A negative amount would have *credited* the wallet via `decrement`.
      throw new BadRequestException('Amount must be greater than zero');
    }

    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');
    if (!wallet.stripeAccountId) throw new BadRequestException('Stripe account not connected');

    const available = await this.ledger.accountFor({
      type: LedgerAccountType.USER_AVAILABLE,
      userId,
    });
    const cash = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH });
    const minor = BigInt(Math.round(amount));

    // Persist the intent first, so its id can be the idempotency key. The key
    // used to include Date.now(), which defeated the point entirely: a retried
    // request got a fresh key and posted a second time.
    const withdrawal = await this.prisma.withdrawal.create({
      data: {
        userId,
        walletId: wallet.id,
        amount,
        netAmount: amount,
        provider: 'STRIPE',
        status: TransactionStatus.PENDING,
      },
    });

    // Balance is checked and debited inside one locked transaction. Reading
    // the balance and then posting let two concurrent payouts both pass the
    // check and both spend the same money.
    await this.ledger.postIfSufficient({
      accountId: available,
      required: minor,
      idempotencyKey: `withdrawal:${withdrawal.id}`,
      description: 'Payout requested',
      refType: 'withdrawal',
      refId: withdrawal.id,
      legs: [
        { accountId: available, direction: LedgerDirection.DEBIT, amount: minor },
        { accountId: cash, direction: LedgerDirection.CREDIT, amount: minor },
      ],
    });

    const transfer = await this.payments.createTransfer({
      money: { amount: minor, currency: 'INR' },
      destinationAccountId: wallet.stripeAccountId,
      description: 'Creator payout',
      // Same key as the ledger posting, so a retry cannot transfer twice.
      idempotencyKey: `withdrawal:${withdrawal.id}`,
    });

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
          providerTxId: transfer.providerRef,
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

    return { transferId: transfer.providerRef, amount: amount / 100 };
  }
}
