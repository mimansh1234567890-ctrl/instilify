import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_PLATFORM_FEE_BPS, MAX_PLATFORM_FEE_BPS } from '../config/env.validation';
import { fromMinor, rupees } from '../common/money';
import { WithholdingService } from '../tax/withholding.service';
import { ReferralConversionService } from '../referrals/referral-conversion.service';
import { splitWithholdings, deductionPeriodOf } from '../tax/withholding';
import { clampPage, clampTake } from '../common/pagination';
import { PrismaService } from '../common/prisma.service';
import { ConfigKey, SystemConfigService } from '../operations/system-config.service';
import { Inject } from '@nestjs/common';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../payments/payment-provider.interface';
import { LedgerService } from '../ledger/ledger.service';
import { AuditService } from '../audit/audit.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { CashfreePayoutsService, type BeneficiaryDetails } from './cashfree-payouts.service';
import { ApplicationStatus, DisputeStatus, LedgerAccountType, LedgerDirection, NotificationType } from '@prisma/client';
import { TransactionType, TransactionStatus, EscrowStatus, MilestoneStatus, OfferStatus } from '@prisma/client';

/**
 * Instilify's cut, read from configuration rather than compiled in.
 *
 * It was a module constant, which made the rate a property of the build: no
 * deployment could price differently, and no escrow could explain the number it
 * had been charged. The rate is now configured once and **snapshotted onto the
 * escrow at funding**, so changing it prices new deals and leaves running ones
 * exactly as they were.
 *
 * The cancellation and refund maths deliberately keep reading `platformFee`,
 * the amount, rather than this rate. That is what makes a rate change incapable
 * of repricing a deal that is already in flight.
 */
function configuredFeeBps(config: ConfigService): number {
  const raw = config.get<string>('PLATFORM_FEE_BPS');
  if (raw === undefined || raw === '') return DEFAULT_PLATFORM_FEE_BPS;
  const bps = Number(raw);
  // Boot validation already rejected a malformed value; this is the guard for
  // a code path that reaches here some other way, and it fails closed on the
  // previous rate rather than on something arbitrary.
  if (!Number.isInteger(bps) || bps < 0 || bps > MAX_PLATFORM_FEE_BPS) {
    return DEFAULT_PLATFORM_FEE_BPS;
  }
  return bps;
}

@Injectable()
export class WalletService {
  private readonly log = new Logger(WalletService.name);

  constructor(
    private prisma: PrismaService,
    // Typed as the interface: the wallet should not know which provider is
    // behind it, so a second one can be added without touching this file.
    @Inject(PAYMENT_PROVIDER) private payments: PaymentProvider,
    private ledger: LedgerService,
    private withholding: WithholdingService,
    private audit: AuditService,
    private notifier: DealNotifier,
    // Beneficiary registration is provider-specific account setup and is not
    // part of the PaymentProvider interface, so it stays on its own service.
    private payouts: CashfreePayoutsService,
    private config: ConfigService,
    // The referral loop closes on a completed deal, not on a sign-up. Last in
    // the list because the two wallet specs construct this positionally.
    private referralConversion: ReferralConversionService,
    private systemConfig: SystemConfigService,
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
      _sum: { amount: true, releasedAmount: true },
    });

    /**
     * The same question asked from the creator's side of the deal.
     *
     * `escrowTotal` above filters on `brandId`, so for a creator it is always
     * zero — and both the home hero and the wallet screen rendered it as
     * "in escrow" regardless of which role was signed in. Measured against the
     * demo account: a FUNDED escrow of 150,000 with nothing released showed
     * the brand 150,000 and the creator 0. Escrow's whole promise to a creator
     * is that they can see the money is already held, and the product told
     * them there was none.
     *
     * Summed on `creatorAmount`, not `amount`. The brand has committed the
     * gross; what is held *for the creator* is the gross less the platform fee,
     * which is the figure they will actually be paid. `releasedAmount` is
     * documented on the model as a portion of `creatorAmount`, so the two
     * subtract cleanly.
     *
     * Read-only: this adds an aggregate and no write, and leaves the brand-side
     * figure, the fee maths and every release path exactly as they were.
     */
    const heldForCreator = await this.prisma.escrow.aggregate({
      where: {
        creatorId: userId,
        status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] },
      },
      _sum: { creatorAmount: true, releasedAmount: true },
    });

    /**
     * Everything this brand has actually paid into escrow, ever.
     *
     * The home hero labelled `wallet.totalEarned` "Total funded" for a brand,
     * and that column is only ever incremented on a *creator's* wallet — on
     * release and on a dispute payout. So a brand's headline figure was not
     * merely stale, it was structurally always zero: the demo brand had funded
     * 150,000 and its own home screen read "Total funded ₹0" directly above
     * "₹1.5K in escrow", contradicting itself on one card.
     *
     * Keyed on `fundedAt`, not on status, because status moves on: an escrow
     * that has been released or refunded was still funded, and a cumulative
     * total that shrinks when a deal completes is not a total. PENDING_PAYMENT
     * rows are excluded by the same condition — `fundedAt` is null until the
     * provider webhook confirms the charge, so an abandoned checkout cannot
     * inflate this.
     *
     * `amount`, not `creatorAmount`: this is what the brand paid, fee included.
     */
    const fundedByBrand = await this.prisma.escrow.aggregate({
      where: { brandId: userId, fundedAt: { not: null } },
      _sum: { amount: true },
    });

    /*
     * The ledger is the authority: it is derived from immutable entries, so a
     * missed write shows up as a mismatch rather than as a wrong number nobody
     * can explain. `wallet.balance` is still maintained as a cache.
     *
     * The comment here used to say both were returned "so drift is visible
     * instead of silent". They were not: the difference was computed into a
     * local and then dropped, and with `noUnusedLocals` off nothing objected —
     * so the one check that could catch the cache disagreeing with the ledger
     * ran on every balance read and discarded its own answer.
     *
     * It is a warning rather than a returned field. A creator reading their
     * balance cannot act on an accounting discrepancy, and putting it in the
     * payload would make it their problem; whoever is on call can actually
     * chase it. The amounts are money, not secrets, and the account has to be
     * named or the log cannot be followed up.
     *
     * Kept as BigInt throughout. Converting to Number to subtract would put
     * the drift check itself in floating point, which is the thing it exists
     * to detect.
     */
    const ledgerAvailable = await this.ledger.availableBalance(userId);
    const drift = ledgerAvailable - wallet.balance;
    if (drift !== 0n) {
      this.log.warn(
        `Wallet cache disagrees with the ledger for ${userId}: ` +
          `ledger ${ledgerAvailable}, cached ${wallet.balance}, drift ${drift}`,
      );
    }

    return {
      available: ledgerAvailable,
      pending: pending._sum.netAmount ?? 0n,
      /**
       * What is still held, which is what a brand means by "in escrow".
       *
       * This was `amount - creatorAmount` — and those two differ by exactly
       * the platform fee, so the figure shown was Instilify's cut rather than
       * the money committed to creators. On a ₹20,000 escrow it read ₹1,000.
       * Held is the funded amount less what has actually been paid out.
       */
      escrow: (escrowTotal._sum.amount ?? 0n) - (escrowTotal._sum.releasedAmount ?? 0n),
      /**
       * What is held *for* the caller, as a creator — money a brand has funded
       * against their work and not yet released. Zero for a brand, exactly as
       * `escrow` is zero for a creator: the two fields are the same question
       * asked from opposite ends of a deal, and a screen picks by role.
       */
      heldForYou:
        (heldForCreator._sum.creatorAmount ?? 0n) -
        (heldForCreator._sum.releasedAmount ?? 0n),
      totalEarned: wallet.totalEarned,
      /** Cumulative, and the brand-side counterpart to `totalEarned`. */
      totalFunded: fundedByBrand._sum.amount ?? 0n,
      totalWithdrawn: wallet.totalWithdrawn,
    };
  }

  /**
   * Escrows the caller is party to, either side.
   *
   * There was no way to list these at all. They came back nested inside a
   * campaign, and only for the brand that owns it — so a creator could not
   * see money being held for them anywhere in the product, which is the one
   * thing escrow is supposed to give them.
   */
  async listEscrows(userId: string, cursor?: string, take?: number) {
    return this.prisma.escrow.findMany({
      where: { OR: [{ brandId: userId }, { creatorId: userId }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      /**
       * An explicit projection, because `include:` is not one.
       *
       * `include` returns every scalar column on the model alongside the
       * relations, and Escrow carries the payment provider's plumbing:
       * `paymentIntentId` is Cashfree's merchant order id — the `{order_id}`
       * path parameter used to issue refunds and the key `refund.succeeded`
       * resolves against — plus `fundingKey` and a free-form `metadata` blob.
       * All three were shipped to **both** parties, so a creator received the
       * brand's payment order id, which is no part of their side of the deal.
       *
       * The sibling refund query in `cancellations.service.ts` already states
       * the rule this now follows: the `select` is the security boundary, and
       * provider references are internal. Listing fields explicitly also means
       * a future column is private until someone decides otherwise, rather
       * than public until someone notices.
       */
      select: {
        id: true,
        status: true,
        amount: true,
        platformFee: true,
        creatorAmount: true,
        releasedAmount: true,
        currency: true,
        campaignId: true,
        brandId: true,
        creatorId: true,
        milestoneId: true,
        fundedAt: true,
        releasedAt: true,
        refundedAt: true,
        createdAt: true,
        updatedAt: true,
        campaign: { select: { id: true, title: true } },
        brand: { select: { id: true, name: true, handle: true } },
        creator: { select: { id: true, name: true, handle: true } },
        disputes: {
          where: { status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.ESCALATED] } },
          select: { id: true, status: true },
        },
      },
    });
  }

  /** Get transaction history for a user. */
  async getTransactions(userId: string, page = 1, limit = 20) {
    page = clampPage(page);
    limit = clampTake(limit);
    const [transactions, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.transaction.count({ where: { userId } }),
    ]);

    return { transactions, total, page, totalPages: Math.ceil(total / limit) };
  }

  /**
   * Start funding a campaign escrow.
   *
   * This creates the *intent* to fund. It does not mean the brand has paid —
   * that only becomes true when the provider says so, which is why the row
   * starts at PENDING_PAYMENT and the brand's transaction starts PENDING. The
   * previous version wrote FUNDED and COMPLETED before the charge had
   * settled, so an abandoned checkout left an escrow that looked payable and
   * a brand ledger showing money it had never sent.
   *
   * Retrying is safe. The PaymentIntent was already idempotent, but
   * `escrow.create` was not, so a retried call deduplicated the charge and
   * then wrote a second escrow against it. The funding key is now stored and
   * unique, and an existing row is returned instead.
   */
  /**
   * A fresh payment session for an escrow that is already waiting to be paid.
   *
   * The same move the retry branch of `fundEscrow` makes: `createIntent` with
   * the attempt's own `fundingKey`, so the provider sees the order it already
   * has rather than a second one. Sessions expire, which is why nothing stores
   * one — it is minted when somebody is about to pay.
   *
   * Lives here rather than in the checkout service because this is where the
   * provider and the funding key are, and a second place that knows how to
   * open an order is a second place that can get it wrong.
   */
  async paymentSessionFor(escrowId: string, brandUserId: string): Promise<string> {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: {
        id: true, brandId: true, creatorId: true, campaignId: true,
        status: true, amount: true, fundingKey: true,
      },
    });
    // Same refusal for someone else's escrow as for one that does not exist.
    if (!escrow || escrow.brandId !== brandUserId) throw new NotFoundException('Escrow not found');
    if (escrow.status !== EscrowStatus.PENDING_PAYMENT) {
      throw new BadRequestException('This escrow is not waiting for payment.');
    }

    const brand = await this.prisma.user.findUnique({
      where: { id: brandUserId },
      select: { phone: true, email: true },
    });
    if (!brand?.phone) {
      // The provider rejects an order without one, and a brand should hear
      // which detail is missing rather than a provider error.
      throw new BadRequestException(
        'Add a phone number to your account — the payment provider requires one.',
      );
    }

    const intent = await this.payments.createIntent({
      money: { amount: escrow.amount, currency: 'INR' },
      idempotencyKey: escrow.fundingKey ?? escrow.id,
      metadata: {
        campaignId: escrow.campaignId,
        userId: brandUserId,
        creatorUserId: escrow.creatorId,
        escrowId: escrow.id,
        type: 'escrow',
        customerPhone: brand.phone,
        ...(brand.email && { customerEmail: brand.email }),
      },
    });

    if (!intent.clientSecret) {
      throw new BadRequestException('The provider did not return a payment session.');
    }
    return intent.clientSecret;
  }

  async fundEscrow(campaignId: string, brandUserId: string, creatorUserId: string, amount: number) {
    if (!Number.isInteger(amount)) {
      throw new BadRequestException('Amount must be a whole number of paise');
    }

    /**
     * Only the brand that owns the campaign may fund it.
     *
     * `releaseEscrow` and `addMilestone` both check this and funding did not,
     * so any BRAND account could open an escrow against a campaign it had
     * nothing to do with. Nothing was stolen by it — the payer's own money goes
     * in and the payee is fixed at funding — but it plants an escrow, and a
     * creator, on someone else's campaign, and every downstream rule (release,
     * milestone allocation, campaign completion) then reasons about a deal the
     * campaign's real owner never agreed to.
     */
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { brandId: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');
    if (campaign.brandId !== brandUserId) {
      throw new ForbiddenException('Only the brand running this campaign can fund it');
    }

    /**
     * Cashfree requires a customer phone on every order.
     *
     * `createIntent` throws without one, so the moment credentials exist this
     * whole path fails on the first real call — a bug that could not surface
     * locally, because the provider is never reached without keys.
     */
    const brand = await this.prisma.user.findUnique({
      where: { id: brandUserId },
      select: { phone: true, email: true, name: true },
    });
    if (!brand?.phone) {
      throw new BadRequestException(
        'Add a phone number to your account before funding — the payment provider requires one',
      );
    }

    const minor = BigInt(amount);
    if (minor <= 0n) throw new BadRequestException('Amount must be greater than zero');

    /**
     * The escrow must fund what the two sides actually agreed.
     *
     * The brand used to pass any number it liked, so the price a creator
     * accepted and the money that appeared in escrow were unrelated — a
     * creator could agree ₹20,000 and find ₹2,000 held. When an accepted offer
     * exists, it is the authority; the brand may still overfund (paying more
     * than agreed harms nobody) but never underfund.
     *
     * Applications without an agreed price are left alone, so campaigns that
     * predate negotiation keep working.
     */
    /**
     * The payee has to be someone actually on this campaign.
     *
     * This looked the application up only to read `agreedAmount`, and a missing
     * one simply skipped the price check — so a brand could fund an escrow
     * naming any user id at all as the creator. It is the brand's own money, so
     * nothing is stolen, but it puts a person who never applied into a deal
     * that every downstream rule then treats as real: campaign completion
     * counts the escrow, release pays them, and the marketplace has no record
     * of them ever agreeing to anything. For a platform that holds money on
     * other people's behalf, paying an account with no link to the deal is the
     * part that matters.
     */
    /**
     * One readiness check, shared with the endpoint the app calls first.
     *
     * Written once so the button and the guard can never disagree: a UI that
     * says "ready" against a server that then refuses is worse than no check
     * at all.
     */
    const readiness = await this.readyToFund(campaignId, brandUserId, creatorUserId);
    if (!readiness.ready) {
      throw new BadRequestException(readiness.reasons.join('. '));
    }
    const application = { agreedAmount: readiness.agreedAmount };
    /**
     * The escrow funds the agreed price exactly.
     *
     * This was a floor rather than an equality — underfunding was refused,
     * overfunding waved through on the reasoning that a brand may pay more
     * than it promised. That is a nicety that costs the invariant: with any
     * amount above the agreement allowed, "what is this deal worth" still has
     * two answers, and the difference sits in escrow belonging to a milestone
     * that does not exist. Partial funding is deliberately **not** supported;
     * if it is ever wanted it needs its own workflow and its own tests, not a
     * loose comparison here.
     */
    if (application?.agreedAmount != null && minor !== application.agreedAmount) {
      throw new BadRequestException(
        `The agreed price is ${fromMinor(application.agreedAmount)} — fund exactly that`,
      );
    }

    const feeBps = configuredFeeBps(this.config);
    /**
     * Three withholdings now, not one.
     *
     * The fee is Instilify's; GST on that fee and TDS under s.194-O are
     * collected on the government's behalf and are not revenue. All three are
     * taken here, at funding, for the same reason the fee always was: the
     * escrow has to hold enough to satisfy every claim on it, and a deduction
     * decided at release time would be a rate applied to money that had already
     * been promised.
     *
     * Both tax rates are zero until the company is registered to charge them,
     * so an unconfigured deployment produces exactly the split it produced
     * before this existed. See `WithholdingService`.
     */
    const rates = await this.withholding.ratesFor(creatorUserId, minor, feeBps);
    const { platformFee, gstOnFee, tds, creatorAmount } = splitWithholdings(minor, rates);

    /**
     * A funding attempt, not "the" funding attempt.
     *
     * The key used to be `escrow-fund:{campaign}:{creator}:{amount}` and the
     * lookup returned whatever it found, **whatever state it was in**. So a
     * brand who cancelled a deal and then went ahead again at the same price
     * got the CANCELLED escrow back with a fresh payment session — and when
     * that payment succeeded the webhook posted to ESCROW_HELD and then failed
     * to claim the row, because the claim is scoped to PENDING_PAYMENT. Money
     * credited, escrow terminal, and no path could move it: release refuses
     * CANCELLED and so does cancellation. The money was stranded.
     *
     * Deals are looked up by what actually identifies them — campaign, creator,
     * amount — rather than by parsing a string, so a ₹3,000 deal can never be
     * confused with a ₹30,000 one by prefix. Only a live PENDING_PAYMENT
     * attempt is reusable; anything terminal is history and stays untouched.
     */
    const attempts = await this.prisma.escrow.findMany({
      where: { campaignId, creatorId: creatorUserId, amount: minor },
      select: { id: true, status: true, fundingKey: true },
      orderBy: { createdAt: 'asc' },
    });

    const baseKey = `escrow-fund:${campaignId}:${creatorUserId}:${minor}`;
    /**
     * A second attempt is a new financial object and needs its own identity —
     * the provider deduplicates on the order id, so reusing it would make
     * Cashfree treat the new payment as the old one and leave the webhook
     * unable to say which escrow it funded.
     *
     * Derived from the attempt count rather than random, so two concurrent
     * requests build the same key: one wins the unique index and the other
     * takes the P2002 path below and is handed the winner. Idempotency is
     * preserved by the constraint, exactly as it was.
     */
    const fundingKey = attempts.length === 0 ? baseKey : `${baseKey}#${attempts.length + 1}`;

    const existing = attempts.find((e) => e.status === EscrowStatus.PENDING_PAYMENT);
    if (existing) {
      // Same attempt as before. Hand back the same escrow and a fresh client
      // secret for the same charge rather than starting a second one.
      const retry = await this.payments.createIntent({
        money: { amount: minor, currency: 'INR' },
        // The open attempt's own key, so the provider sees the same order.
        idempotencyKey: existing.fundingKey ?? baseKey,
        metadata: {
          campaignId,
          userId: brandUserId,
          creatorUserId,
          escrowId: existing.id,
          type: 'escrow',
          customerPhone: brand.phone,
          customerEmail: brand.email,
        },
      });
      return { escrow: existing, clientSecret: retry.clientSecret };
    }

    const brandWallet = await this.prisma.wallet.upsert({
      where: { userId: brandUserId },
      create: { userId: brandUserId },
      update: {},
    });

    // The row comes first so the intent can carry its id: the webhook needs to
    // know which escrow was paid for, and matching on campaign alone breaks as
    // soon as a campaign has two.
    let escrow;
    try {
      escrow = await this.prisma.escrow.create({
        data: {
          campaignId,
          brandId: brandUserId,
          creatorId: creatorUserId,
          amount: minor,
          platformFee,
          // Snapshotted, so this escrow can always explain its own price --
          // including to a creator asking why a deduction was made, and to a
          // return filed months later under a rate that has since changed.
          feeBps,
          gstOnFee,
          gstBps: rates.gstBps,
          tdsAmount: tds,
          tdsBps: rates.tdsBps,
          creatorAmount,
          fundingKey,
          status: EscrowStatus.PENDING_PAYMENT,
        },
      });
    } catch (err) {
      /**
       * Two "Fund" taps at once.
       *
       * The attempt lookup above is a read, so both racers see the same
       * attempt count, build the same key and insert; the unique `fundingKey`
       * refuses the second. It was never a double-charge —
       * that is what the key is for — but the loser got a 500 on the funding
       * path, which is indistinguishable from a real failure to the brand
       * looking at it. Same treatment `ledger.post` already gives the same
       * race: hand back the row that won.
       */
      if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
        const winner = await this.prisma.escrow.findUnique({ where: { fundingKey } });
        if (winner) {
          const retry = await this.payments.createIntent({
            money: { amount: minor, currency: 'INR' },
            idempotencyKey: fundingKey,
            metadata: {
              campaignId,
              userId: brandUserId,
              creatorUserId,
              escrowId: winner.id,
              type: 'escrow',
              customerPhone: brand.phone,
              customerEmail: brand.email,
            },
          });
          return { escrow: winner, clientSecret: retry.clientSecret };
        }
      }
      throw err;
    }

    const paymentIntent = await this.payments.createIntent({
      money: { amount: minor, currency: 'INR' },
      idempotencyKey: fundingKey,
      metadata: {
        campaignId,
        userId: brandUserId,
        creatorUserId,
        escrowId: escrow.id,
        type: 'escrow',
        customerPhone: brand.phone,
        customerEmail: brand.email,
      },
    });

    /**
     * The **merchant** order id, which is now what `providerRef` carries.
     *
     * Two things depend on it: a dispute refund uses it as the `{order_id}`
     * path parameter (Cashfree documents that as *your* order id, not
     * `cf_order_id`), and a payment webhook that arrives without `order_tags`
     * finds its escrow by matching on it.
     */
    const withIntent = await this.prisma.escrow.update({
      where: { id: escrow.id },
      data: { paymentIntentId: paymentIntent.providerRef },
    });

    /**
     * `funding_started`, not `funded`.
     *
     * This said `escrow.funded` and ran here, where nothing has been paid — so
     * the audit log, the one record you would open to investigate a payment
     * dispute, asserted that money had arrived at the moment an order was
     * created. The real `escrow.funded` is written by the webhook handler, when
     * the provider confirms it.
     */
    await this.audit.record({
      userId: brandUserId,
      action: 'escrow.funding_started',
      resourceType: 'escrow',
      resourceId: escrow.id,
      metadata: {
        campaignId,
        creatorId: creatorUserId,
        amount: minor.toString(),
        paymentIntentId: paymentIntent.providerRef,
      },
    });

    /**
     * The creator is deliberately not told yet.
     *
     * This sent "The money is in escrow — ₹X is being held for you" right here,
     * against a row that is still PENDING_PAYMENT. Nothing had been paid: the
     * brand had opened a checkout, and might close it. A creator reading that
     * starts work on money that does not exist, which is the exact promise
     * escrow exists to make honestly. The notification now goes out from the
     * webhook, once the payment is confirmed.
     */

    await this.prisma.transaction.create({
      data: {
        userId: brandUserId,
        walletId: brandWallet.id,
        type: TransactionType.ESCROW_FUND,
        status: TransactionStatus.PENDING,
        amount: -minor,
        fee: 0n,
        netAmount: -minor,
        description: `Escrow funding for campaign`,
        referenceType: 'escrow',
        referenceId: escrow.id,
      },
    });

    return { escrow: withIntent, clientSecret: paymentIntent.clientSecret };
  }

  /** Release escrow to creator (milestone completion). */
  /**
   * Is this deal ready to be funded?
   *
   * The invariant §4 asks for is that milestone amounts sum to the agreed
   * amount. Enforcing that on every save would refuse to store a campaign
   * halfway through being planned, which makes the product unusable while a
   * brand is still thinking. So it is enforced at the moment it starts
   * mattering: money about to move.
   *
   * Returned as a list of reasons rather than a single boolean because the
   * brand needs to know *what* is missing. A 400 saying "not ready" is a
   * puzzle; "milestones add up to ₹2,000 of the ₹3,000 agreed" is an
   * instruction.
   */
  async readyToFund(campaignId: string, brandUserId: string, creatorUserId: string) {
    const reasons: string[] = [];

    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { brandId: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');
    if (campaign.brandId !== brandUserId) {
      throw new ForbiddenException('Only the brand running this campaign can fund it');
    }

    const brand = await this.prisma.user.findUnique({
      where: { id: brandUserId },
      select: { phone: true },
    });
    if (!brand?.phone) {
      reasons.push('Add a phone number to your account — the payment provider requires one');
    }

    const application = await this.prisma.campaignApplication.findFirst({
      where: { campaignId, creatorId: creatorUserId },
      select: { agreedAmount: true, status: true },
    });
    if (!application) {
      reasons.push('That creator has not applied to this campaign');
    } else if (application.status !== ApplicationStatus.ACCEPTED) {
      reasons.push('Accept this creator onto the campaign first');
    }

    const agreed = application?.agreedAmount ?? null;
    if (application && agreed == null) {
      reasons.push('Agree a price with this creator before funding');
    }

    /**
     * The milestone sum, checked here and nowhere earlier.
     *
     * A campaign with no milestones is a one-shot deal and legitimate — the
     * release path already handles it — so only a campaign that uses them has
     * to add up.
     */
    const milestones = await this.prisma.milestone.findMany({
      where: { campaignId, creatorId: creatorUserId },
      select: { amount: true },
    });
    const allocated = milestones.reduce((sum, m) => sum + m.amount, 0n);
    if (agreed != null && milestones.length > 0 && allocated !== agreed) {
      reasons.push(
        allocated < agreed
          ? `Milestones add up to ${fromMinor(allocated)} of the ${fromMinor(agreed)} agreed — assign the remaining ${fromMinor(agreed - allocated)}`
          : `Milestones add up to ${fromMinor(allocated)}, more than the ${fromMinor(agreed)} agreed`,
      );
    }

    /**
     * A contract is **not** required to fund. Decided, not overlooked.
     *
     * The audit's question was fair: the product talks about Contract → Funding,
     * and the API lets a brand fund with only an accepted application. Gating on
     * a SIGNED contract was the alternative and is the wrong call here, because
     * the commercial agreement already exists elsewhere and is already enforced
     * — the accepted `Offer` writes `agreedAmount`, a contract's total must
     * equal it, and this method funds exactly that figure. A contract adds a
     * written record of the terms, which is worth having and is not what makes
     * the price binding.
     *
     * Requiring one would also block the brand-initiated flow end to end, where
     * a proposal is accepted and funded without anyone drafting a document.
     *
     * So it is reported rather than enforced: the brand sees whether a contract
     * exists and can choose to draw one up first. `contract` on the response is
     * information for the UI, never a gate.
     */
    const contract = await this.prisma.contract.findFirst({
      where: { campaignId, creatorId: creatorUserId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true },
    });

    // An escrow already funded for this pair is not a second deal.
    const existing = await this.prisma.escrow.findFirst({
      where: {
        campaignId,
        creatorId: creatorUserId,
        status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE, EscrowStatus.DISPUTED] },
      },
      select: { id: true },
    });
    if (existing) reasons.push('This creator already has a funded escrow on this campaign');

    /**
     * A finished deal is not a reason to charge the brand again.
     *
     * ── The decision, stated rather than defaulted ────────────────────
     *
     * Funding requires an ACCEPTED application carrying an `agreedAmount`, and
     * that row does not change when a deal completes. So after a settled deal
     * the same agreement is still sitting there, and tapping Fund again passed
     * every gate: a second escrow, a second Cashfree order, a second real
     * charge for one piece of work already paid for.
     *
     * Repeat business on the same campaign is legitimate — a brand who liked
     * the first reel should be able to commission a second — so this does not
     * refuse it. What it refuses is a repeat with *no new agreement behind it*,
     * which is a mis-tap rather than a deal. An offer accepted after the last
     * escrow was opened is the existing domain's own evidence that the two
     * sides agreed again, and it is what unlocks funding.
     *
     * Reachable only since `bc584e0` changed funding to reuse an attempt only
     * while it is PENDING_PAYMENT; before that the settled escrow was handed
     * back instead, which had its own problems but not this one.
     */
    const settled = await this.prisma.escrow.findFirst({
      where: {
        campaignId,
        creatorId: creatorUserId,
        status: { in: [EscrowStatus.RELEASED, EscrowStatus.REFUNDED, EscrowStatus.CANCELLED] },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, createdAt: true },
    });
    if (settled) {
      const newAgreement = await this.prisma.offer.findFirst({
        where: {
          application: { campaignId, creatorId: creatorUserId },
          status: OfferStatus.ACCEPTED,
          createdAt: { gt: settled.createdAt },
        },
        select: { id: true },
      });
      /**
       * A cancelled deal is exempt.
       *
       * Nobody was paid and nothing was delivered, so funding again is the
       * brand resuming the deal they already agreed — which is exactly the
       * flow `bc584e0` exists to support, and blocking it here would undo
       * that fix.
       */
      if (!newAgreement && settled.status !== EscrowStatus.CANCELLED) {
        reasons.push(
          'This deal has already been paid and settled — agree a new offer with this creator before funding again',
        );
      }
    }

    return {
      ready: reasons.length === 0,
      agreedAmount: agreed,
      milestoneTotal: allocated,
      usesMilestones: milestones.length > 0,
      /** Informational. Funding does not require one — see the note above. */
      contract: contract ? { id: contract.id, status: contract.status } : null,
      reasons,
    };
  }

  /**
   * Has this escrow actually been paid for?
   *
   * The app cannot answer this from the checkout sheet. A payer returning to
   * the app proves they came back, not that the payment settled — they may
   * have cancelled, or the bank may still be deciding. The escrow becomes
   * FUNDED only when the provider's webhook confirms it, so the app has to ask
   * the server rather than assume from its own navigation.
   */
  async escrowStatus(escrowId: string, userId: string) {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: { id: true, brandId: true, creatorId: true, status: true, amount: true, campaignId: true },
    });
    if (!escrow) throw new NotFoundException('Escrow not found');
    if (escrow.brandId !== userId && escrow.creatorId !== userId) {
      throw new NotFoundException('Escrow not found');
    }

    /**
     * Waiting and refused are different answers.
     *
     * `funded: false` covers both, and the screen showed the same "waiting for
     * payment" for each — so a brand whose card was declined twenty minutes ago
     * saw exactly what a brand whose bank is still deciding sees, with nothing
     * to do about it. The escrow itself stays PENDING_PAYMENT either way,
     * because the deal is still fundable; what differs is the last attempt.
     */
    const lastAttempt = await this.prisma.transaction.findFirst({
      where: { referenceType: 'escrow', referenceId: escrow.id, type: TransactionType.ESCROW_FUND },
      orderBy: { createdAt: 'desc' },
      select: { status: true },
    });

    return {
      escrowId: escrow.id,
      campaignId: escrow.campaignId,
      status: escrow.status,
      funded: escrow.status !== EscrowStatus.PENDING_PAYMENT,
      /** The provider said the payment did not complete. The brand can retry. */
      lastPaymentFailed: lastAttempt?.status === TransactionStatus.FAILED,
      amount: escrow.amount,
    };
  }

  /**
   * What can be released from this escrow right now, and for how much.
   *
   * The app had to work the amount out for itself, which meant reimplementing
   * the fee split on the client — the same arithmetic in two places, free to
   * drift, and wrong the moment either changed. Worse, it could not know which
   * milestone to name, so every release from the UI now fails.
   *
   * So the server answers the question instead. Each entry is a milestone that
   * is approved, unpaid, and covered by what the escrow still holds, together
   * with the exact figure `releaseEscrow` will accept for it.
   */
  async releasableFor(escrowId: string, callerUserId: string) {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: {
        id: true,
        brandId: true,
        creatorId: true,
        campaignId: true,
        amount: true,
        creatorAmount: true,
        releasedAmount: true,
        status: true,
      },
    });
    if (!escrow) throw new NotFoundException('Escrow not found');
    // Either party may look; only the brand can act on it.
    if (escrow.brandId !== callerUserId && escrow.creatorId !== callerUserId) {
      throw new NotFoundException('Escrow not found');
    }

    const remaining = escrow.creatorAmount - escrow.releasedAmount;
    const blocked =
      escrow.status === EscrowStatus.DISPUTED
        ? 'This escrow is disputed and frozen until that is resolved'
        : escrow.status === EscrowStatus.PENDING_PAYMENT
          ? 'This escrow has not been paid for yet'
          : remaining <= 0n
            ? 'This escrow has already paid out in full'
            : null;

    const milestones = await this.prisma.milestone.findMany({
      where: { campaignId: escrow.campaignId, creatorId: escrow.creatorId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, title: true, status: true, amount: true },
    });

    // A one-shot deal has no milestones; the whole remainder is releasable and
    // `releaseEscrow` takes no milestone id.
    if (milestones.length === 0) {
      return {
        escrowId,
        remaining,
        blocked,
        usesMilestones: false,
        items: blocked ? [] : [{ milestoneId: null, title: 'Full remaining amount', payable: remaining }],
      };
    }

    const unpaid = milestones.filter((m) => m.status !== MilestoneStatus.PAID);
    return {
      escrowId,
      remaining,
      blocked,
      usesMilestones: true,
      items: blocked
        ? []
        : milestones
            .filter((m) => m.status === MilestoneStatus.APPROVED)
            .map((m) => ({
              milestoneId: m.id,
              title: m.title,
              // Mirrors releaseEscrow exactly: the last unpaid milestone
              // sweeps the remainder so integer division strands nothing.
              payable:
                unpaid.length === 1 ? remaining : (m.amount * escrow.creatorAmount) / escrow.amount,
            }))
            .filter((m) => m.payable <= remaining && m.payable > 0n),
    };
  }

  /**
   * The entries behind the caller's own balance — "why is this number what it
   * is". Scoped to the caller here so no route ever accepts an account id.
   */
  async statement(userId: string, which: 'available' | 'pending' = 'available', take = 100) {
    return this.ledger.statementForUser(userId, which, clampTake(take));
  }

  async releaseEscrow(
    callerUserId: string,
    escrowId: string,
    creatorUserId: string,
    amount: number,
    milestoneId?: string,
  ) {
    // Whole paise only, like funding and payout. `Math.round` below used to
    // turn 0.5 into 1 paise silently — money that was never asked for.
    if (!Number.isInteger(amount)) {
      throw new BadRequestException('Amount must be a whole number of paise');
    }
    if (amount <= 0) {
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

    /**
     * Settled means settled, and a cancelled deal is settled.
     *
     * `CANCELLED` was added to the enum when the state machine was prepared and
     * this guard was not widened with it — so a deal both parties had agreed to
     * end could still be released, paying a creator out of money that had
     * already been refunded to the brand. Found by the cancellation e2e, which
     * is exactly what that test is for.
     */
    if (
      escrow.status === EscrowStatus.RELEASED ||
      escrow.status === EscrowStatus.REFUNDED ||
      escrow.status === EscrowStatus.CANCELLED
    ) {
      throw new BadRequestException('This escrow has already been settled');
    }

    // An open dispute holds the escrow shut. Without this the brand can keep
    // releasing while the dispute is being reviewed, and there is nothing left
    // to award by the time anyone decides it.
    if (escrow.status === EscrowStatus.DISPUTED) {
      throw new BadRequestException('This escrow is disputed and cannot be released until that is resolved');
    }

    if (escrow.status === EscrowStatus.PENDING_PAYMENT) {
      throw new BadRequestException('This escrow has not been paid for yet');
    }

    /**
     * Money follows accepted work, and it pays for a *named* piece of it.
     *
     * The escrow and the milestones were two independent systems: a brand
     * could release the full amount with every milestone still in SUBMITTED,
     * and approving a milestone did nothing to the money. The first version of
     * this check only asked whether *some* approved milestone existed, which
     * still let one approval justify every release on the campaign.
     *
     * So the release now names the milestone it settles, and that milestone
     * has to belong to this deal, be approved, be covered by what the escrow
     * still holds, and not already have been paid.
     *
     * Scoped to campaigns that actually use milestones — a one-shot deal has
     * none, and gating those on a milestone that will never exist would strand
     * the escrow with no way to pay the creator.
     */
    const milestones = await this.prisma.milestone.findMany({
      where: { campaignId: escrow.campaignId, creatorId: creatorUserId },
      select: { id: true, status: true, amount: true },
    });

    let target: { id: string; status: MilestoneStatus; amount: bigint } | null = null;
    if (milestones.length > 0) {
      if (!milestoneId) {
        throw new BadRequestException('Name the milestone this release pays for');
      }
      // Belongs to the deal: this list is already scoped to the escrow's
      // campaign and its payee, so anything outside it is not part of it.
      target = milestones.find((m) => m.id === milestoneId) ?? null;
      if (!target) {
        throw new BadRequestException('That milestone is not part of this deal');
      }
      if (target.status === MilestoneStatus.PAID) {
        throw new BadRequestException('That milestone has already been paid');
      }
      if (target.status !== MilestoneStatus.APPROVED) {
        throw new BadRequestException(
          'Approve the milestone before releasing against it — money is released against accepted work',
        );
      }
      /**
       * What a milestone is worth *to the creator*.
       *
       * `milestone.amount` is the deal value — what the brand agreed to pay.
       * The escrow releases from `creatorAmount`, which is that figure after
       * the platform fee was withheld at funding, so comparing the release
       * against the gross amount asks for money the escrow does not hold. On a
       * ₹3,000 milestone with a 5% fee the creator's share is ₹2,850.
       *
       * The final unpaid milestone sweeps whatever is left instead of taking
       * its computed share, so integer division can never strand a stray paise
       * in the escrow with no milestone able to claim it.
       */
      const unpaid = milestones.filter((m) => m.status !== MilestoneStatus.PAID);
      const expected =
        unpaid.length === 1
          ? escrow.creatorAmount - escrow.releasedAmount
          : (target.amount * escrow.creatorAmount) / escrow.amount;

      if (BigInt(amount) !== expected) {
        const deductions =
          escrow.tdsAmount > 0n
            ? 'after the platform fee and TDS'
            : 'after the platform fee';
        throw new BadRequestException(
          `That milestone pays ${fromMinor(expected)} ${deductions} — release exactly that`,
        );
      }
    }

    const minor = BigInt(amount);

    // Against what is *left*, not against the original amount. The old check
    // compared every request to `creatorAmount` and nothing ever decremented,
    // so a brand could release the full amount over and over and drain the
    // pooled escrow account.
    const remaining = escrow.creatorAmount - escrow.releasedAmount;
    if (remaining <= 0n) {
      throw new BadRequestException('This escrow has already paid out in full');
    }
    if (minor > remaining) {
      throw new BadRequestException(`Only ${fromMinor(remaining)} is left in this escrow`);
    }

    // The fee is NOT taken again here.
    //
    // It was already withheld at funding: `creatorAmount` is the amount after
    // the cut, and that is the pool this releases from. Charging 5% again on
    // the way out took roughly 9.75% in total, and left the difference sitting
    // in the pooled escrow account belonging to nobody. Instilify's cut is
    // 5%, once.
    const newReleased = escrow.releasedAmount + minor;
    const completesEscrow = newReleased >= escrow.creatorAmount;

    /**
     * Claim, ledger and bookkeeping in **one** transaction.
     *
     * These were four separate commits: claim the escrow row, post to the
     * ledger, write the transaction and wallet cache, close the milestone. If
     * anything after the claim failed — an unbalanced posting, a dropped
     * connection, the process being killed — the escrow's `releasedAmount` had
     * already moved, so the money was recorded as released and never was. The
     * retry then matched nothing (the claim is conditional on the old balance)
     * and answered "this escrow changed while the release was being processed",
     * with no way for anyone to complete or undo it. Support could not fix it
     * from the API at all.
     *
     * The conditional claim still does the concurrency work; the transaction is
     * what makes its consequences all-or-nothing.
     */
    const creatorPayout = minor;
    const platformFee = completesEscrow ? escrow.platformFee : 0n;

    /**
     * Which milestone this release actually closed, if any.
     *
     * Captured from inside the transaction because `audit.record` writes on
     * `this.prisma`, not on `tx` — so the row has to be written afterwards,
     * beside `escrow.released`, in the section that is already "the money is
     * committed, nothing here may break it".
     */
    let closedMilestoneId: string | null = null;

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.escrow.updateMany({
        /*
         * The status as well as `releasedAmount`, and for the mirror of the
         * reason `accept` now pins the amount.
         *
         * The status checks above are a non-transactional read several
         * statements earlier, so a cancellation or a dispute committing in
         * between was invisible here — this claim only pinned the amount, which
         * neither of them writes. A release could then land on an escrow that
         * had just been cancelled, or write `PARTIAL_RELEASE` straight over a
         * `DISPUTED` an open dispute was relying on.
         */
        where: {
          id: escrowId,
          releasedAmount: escrow.releasedAmount,
          status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] },
        },
        data: {
          releasedAmount: newReleased,
          status: completesEscrow ? EscrowStatus.RELEASED : EscrowStatus.PARTIAL_RELEASE,
          ...(completesEscrow && { releasedAt: new Date() }),
        },
      });
      if (claimed.count === 0) {
        throw new BadRequestException(
          'This escrow changed while the release was being processed; check it and retry',
        );
      }

      const creatorWallet = await tx.wallet.upsert({
        where: { userId: creatorUserId },
        create: { userId: creatorUserId },
        update: {},
      });

      const escrowAcct = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD }, tx);
      const creatorAcct = await this.ledger.accountFor(
        { type: LedgerAccountType.USER_AVAILABLE, userId: creatorUserId },
        tx,
      );
      const feeAcct = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_FEE }, tx);

      // Keyed by the claim it settles, not by the amount — two legitimate
      // partial releases of the same size are different events and must both
      // post, while a replay of one of them must not.
      await this.ledger.post(
        {
          idempotencyKey: `escrow-release:${escrowId}:${newReleased}`,
          description: 'Escrow released to creator',
          refType: 'escrow',
          refId: escrowId,
          legs: [
            { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: minor },
            { accountId: creatorAcct, direction: LedgerDirection.CREDIT, amount: minor },
          ],
        },
        tx,
      );

      /**
       * The withholdings land when the escrow is finished, which is also what
       * empties ESCROW_HELD for it exactly:
       *
       *     creatorAmount + platformFee + gstOnFee + tdsAmount = amount
       *
       * Three separate postings rather than one combined entry, because the
       * three amounts are owed to three different parties and are reported on
       * three different returns. A single "deductions" line would have to be
       * taken apart again by anyone who needed either half of it.
       */
      if (completesEscrow && escrow.platformFee > 0n) {
        await this.ledger.post(
          {
            idempotencyKey: `escrow-fee:${escrowId}`,
            description: 'Platform fee on completed escrow',
            refType: 'escrow',
            refId: escrowId,
            legs: [
              { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: escrow.platformFee },
              { accountId: feeAcct, direction: LedgerDirection.CREDIT, amount: escrow.platformFee },
            ],
          },
          tx,
        );
      }

      if (completesEscrow && escrow.gstOnFee > 0n) {
        const gstAcct = await this.ledger.accountFor({ type: LedgerAccountType.GST_PAYABLE }, tx);
        await this.ledger.post(
          {
            idempotencyKey: `escrow-gst:${escrowId}`,
            description: 'GST on platform commission',
            refType: 'escrow',
            refId: escrowId,
            legs: [
              { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: escrow.gstOnFee },
              { accountId: gstAcct, direction: LedgerDirection.CREDIT, amount: escrow.gstOnFee },
            ],
          },
          tx,
        );
      }

      if (completesEscrow && escrow.tdsAmount > 0n) {
        const tdsAcct = await this.ledger.accountFor({ type: LedgerAccountType.TDS_PAYABLE }, tx);
        await this.ledger.post(
          {
            idempotencyKey: `escrow-tds:${escrowId}`,
            description: 'TDS withheld under s.194-O',
            refType: 'escrow',
            refId: escrowId,
            legs: [
              { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: escrow.tdsAmount },
              { accountId: tdsAcct, direction: LedgerDirection.CREDIT, amount: escrow.tdsAmount },
            ],
          },
          tx,
        );

        /**
         * The return's copy of the deduction, written in the same transaction
         * as the posting that created the liability.
         *
         * `TdsRecord.escrowId` is unique and this is a `createMany` that skips
         * duplicates, so a replayed release cannot deduct the same creator
         * twice -- the ledger posting is already idempotent on its key and this
         * matches it. Deliberately not derived at filing time: the rate and the
         * threshold that produced this number can both change before the return
         * is filed, and a deduction already taken from someone must not be
         * recomputed under rules that did not apply to it.
         */
        const profile = await tx.taxProfile.findUnique({
          where: { userId: creatorUserId },
          select: { panLast4: true },
        });
        // Anchored to when the escrow withheld, not to when it settled -- the
        // threshold that chose the rate was measured on `fundedAt`, and the two
        // have to land on the same return. See `deductionPeriodOf`.
        const period = deductionPeriodOf(escrow.fundedAt, new Date());
        await tx.tdsRecord.createMany({
          data: [
            {
              deducteeId: creatorUserId,
              escrowId,
              panLast4: profile?.panLast4 ?? null,
              grossAmount: escrow.amount,
              rateBps: escrow.tdsBps,
              tdsAmount: escrow.tdsAmount,
              currency: escrow.currency,
              financialYear: period.financialYear,
              quarter: period.quarter,
            },
          ],
          skipDuplicates: true,
        });
      }

      await tx.transaction.create({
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
      });

      await tx.wallet.update({
        where: { id: creatorWallet.id },
        data: {
          balance: { increment: creatorPayout },
          totalEarned: { increment: creatorPayout },
        },
      });

      /**
       * The release closes the milestone it just paid for.
       *
       * PAID was otherwise unreachable: `MilestonesService.markPaid` set it and
       * no route called that, so every delivered milestone stayed APPROVED for
       * ever and neither party could see which work had actually been paid.
       * That method has since been removed — this is the only place a milestone
       * becomes PAID, and it is inside the transaction that moves the money,
       * which is the only place it belongs. Conditional on APPROVED so it can
       * never run twice on the same row.
       */
      if (target) {
        const closed = await tx.milestone.updateMany({
          where: { id: target.id, status: MilestoneStatus.APPROVED },
          data: { status: MilestoneStatus.PAID, paidAt: new Date() },
        });
        // The count, not the presence of a target: a retry finds the row
        // already PAID and must not write a second history entry for it.
        if (closed.count > 0) closedMilestoneId = target.id;
      }
    });

    // Paise, like every other amount this API returns. Dividing by 100 here
    // made this one response speak rupees while `getBalance` next to it spoke
    // paise — the app then had to know which was which, and that is exactly
    // how a hundredfold error gets in.
    // Money moving was the one thing with no audit row. Every other step of a
    // deal wrote one, so the ledger knew what happened and the deal history
    // did not.
    await this.audit.record({
      userId: callerUserId,
      action: 'escrow.released',
      resourceType: 'escrow',
      resourceId: escrowId,
      metadata: {
        amount: creatorPayout.toString(),
        fee: platformFee.toString(),
        creatorId: creatorUserId,
        ...(target && { milestoneId: target.id }),
      },
    });

    /**
     * The deal history's own record that this milestone was paid.
     *
     * `milestone.paid` is a registered timeline event with the label "Milestone
     * paid", and the only thing that ever wrote it was a method no route
     * called. So the status changed, the money moved, and the one place either
     * party looks to see what happened stayed silent about it.
     *
     * `escrow.released` is not a substitute: it is keyed on the escrow, and a
     * multi-milestone deal releases against it several times.
     */
    if (closedMilestoneId) {
      await this.audit.record({
        userId: callerUserId,
        action: 'milestone.paid',
        resourceType: 'milestone',
        resourceId: closedMilestoneId,
        metadata: { escrowId, amount: creatorPayout.toString() },
      });
    }

    await this.notifier.notify({
      userId: creatorUserId,
      key: `escrow.released:${escrowId}:${newReleased}`,
      type: NotificationType.PAYMENT,
      title: 'You have been paid',
      body: `${rupees(creatorPayout)} has been released to your balance.`,
      data: { escrowId, campaignId: escrow.campaignId },
    });

    /**
     * A completed deal is what converts an invitation.
     *
     * Here rather than at sign-up, because an account is an email address and a
     * loop that rewards accounts collects accounts. This is the first moment a
     * brand has actually paid for work a brand actually approved, which is the
     * only evidence the badge claims to represent.
     *
     * After the transaction and beside the audit and the notification, in the
     * section that is already "the money is committed, nothing here may break
     * it". The service swallows its own failures for the same reason: a growth
     * mechanic must never be able to fail a payment.
     */
    void this.referralConversion.onDealCompleted(creatorUserId).catch((err) => {
      // The service already swallows its own failures, so this cannot fire
      // today. It is here because this was the only `void` in src/ without a
      // catch, it sits on the release path, and its safety depended on another
      // file never throwing before its own try block. The API has been killed
      // once by exactly that shape -- SchedulerWorker's `void this.tick()`.
      this.log.error(`Referral conversion rejected for ${creatorUserId}: ${String(err)}`);
    });

    /**
     * The tax figures ride along so a receipt can show them without a second
     * round trip -- and so the app never has to work out what was deducted,
     * which would be the withholding maths living in two places.
     */
    return {
      released: creatorPayout,
      fee: platformFee,
      gst: completesEscrow ? escrow.gstOnFee : 0n,
      tds: completesEscrow ? escrow.tdsAmount : 0n,
    };
  }

  /**
   * Registers the creator's payout destination.
   *
   * Cashfree has no hosted onboarding page — unlike Stripe Connect, which
   * redirected the creator away and back. The app collects a bank account or a
   * UPI id and registers a beneficiary; payouts are then addressed to the
   * beneficiary id that comes back.
   *
   * The id is derived from the user server-side and never accepted from the
   * client: a client-supplied beneficiary id would let one creator point
   * another's payouts at themselves. The bank details are passed straight to
   * the provider and never stored here, so this service does not become a
   * store of account numbers.
   */
  async registerPayoutAccount(userId: string, details: Omit<BeneficiaryDetails, 'name' | 'email'> & { name?: string; email?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const wallet = await this.prisma.wallet.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });

    const beneficiaryId = await this.payouts.createBeneficiary(userId, {
      name: details.name ?? user.name ?? user.email,
      email: details.email ?? user.email,
      phone: details.phone,
      bankAccount: details.bankAccount,
      ifsc: details.ifsc,
      vpa: details.vpa,
    });

    await this.prisma.wallet.update({
      where: { id: wallet.id },
      data: { payoutAccountId: beneficiaryId, payoutOnboarded: true },
    });

    return { connected: true, accountId: beneficiaryId };
  }

  /** Whether this creator can actually be paid yet. */
  async payoutStatus(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    return {
      connected: Boolean(wallet?.payoutAccountId),
      accountId: wallet?.payoutAccountId ?? null,
    };
  }

  /**
   * Where this creator's money is set to go.
   *
   * Deliberately thin, because the wallet is deliberately thin: registering a
   * payout destination sends the bank or UPI details straight to the payment
   * provider and keeps only the beneficiary id they hand back. We cannot show
   * "HDFC ****1234" because we never stored it, and inventing a masked string
   * would be a lie on the one screen where a creator checks that their money
   * is going to the right place.
   *
   * So this answers the question that can be answered honestly: is a
   * destination connected, when was it set, and can a payout actually run.
   */
  async paymentMethods(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({
      where: { userId },
      select: { payoutAccountId: true, payoutOnboarded: true, updatedAt: true },
    });

    if (!wallet?.payoutAccountId) {
      return {
        connected: false,
        methods: [],
        // Names what the screen should offer rather than leaving it to guess.
        canReceivePayouts: false,
        note: 'No payout destination is connected yet.',
      };
    }

    return {
      connected: true,
      canReceivePayouts: wallet.payoutOnboarded,
      methods: [
        {
          // The provider's handle, which is all we hold. Never bank details.
          reference: wallet.payoutAccountId,
          verifiedWithProvider: wallet.payoutOnboarded,
          connectedAt: wallet.updatedAt,
        },
      ],
      note:
        'Instilify does not store your bank or UPI details — they are held by our payment provider. ' +
        'Change them from Payout account.',
    };
  }

  /** Creator requests payout to their bank. */
  async requestPayout(userId: string, amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) {
      // A negative amount would have *credited* the wallet via `decrement`.
      throw new BadRequestException('Amount must be greater than zero');
    }
    // Paise are the smallest unit there is; a fraction of one is not an amount
    // that can be paid. This used to pass and `Math.round(0.5)` silently made
    // it 1 paise — money input must never be rounded on the caller's behalf.
    if (!Number.isInteger(amount)) {
      throw new BadRequestException('Amount must be a whole number of paise');
    }

    // Get-or-create, like getBalance: a creator who has never received money
    // has no wallet row, and 404 "Wallet not found" is a confusing answer to
    // "why can't I withdraw". The meaningful reason is that they have not
    // connected a payout account, which is the check immediately below.
    const wallet = await this.prisma.wallet.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
    if (!wallet.payoutAccountId) throw new BadRequestException('Payout account not connected');

    /**
     * The floor an operator can set, actually read.
     *
     * `MIN_PAYOUT_PAISE` existed in `SystemConfig` with a default of ₹100 and
     * **nothing consulted it** — a setting somebody could change, get an audit
     * record for, and change nothing. Below the floor a provider's per-transfer
     * fee is a meaningful share of the transfer.
     *
     * Read after the account check so the more useful refusal comes first.
     */
    const floor = Number(await this.systemConfig.get(ConfigKey.MIN_PAYOUT_PAISE));
    if (amount < floor) {
      throw new BadRequestException(
        `The smallest withdrawal is ₹${(floor / 100).toLocaleString('en-IN')}.`,
      );
    }

    const available = await this.ledger.accountFor({
      type: LedgerAccountType.USER_AVAILABLE,
      userId,
    });
    const cash = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH });
    const minor = BigInt(amount);

    // Persist the intent first, so its id can be the idempotency key. The key
    // used to include Date.now(), which defeated the point entirely: a retried
    // request got a fresh key and posted a second time.
    const withdrawal = await this.prisma.withdrawal.create({
      data: {
        userId,
        walletId: wallet.id,
        amount: minor,
        netAmount: minor,
        provider: 'CASHFREE',
        status: TransactionStatus.PENDING,
      },
    });

    // Balance is checked and debited inside one locked transaction. Reading
    // the balance and then posting let two concurrent payouts both pass the
    // check and both spend the same money.
    //
    // A refusal here used to leave the row above PENDING for ever: no ledger
    // posting, no provider call, nothing to resolve it — a payout that appears
    // to be in flight and never was. One user typing too large a number
    // fabricated one. The row is kept rather than deleted, because its id is
    // the idempotency key and reusing it later must stay impossible, but it is
    // marked FAILED with the reason so no operator, reconciliation or creator
    // ever sees a phantom pending payout.
    try {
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
    } catch (err) {
      await this.prisma.withdrawal.update({
        where: { id: withdrawal.id },
        data: {
          status: TransactionStatus.FAILED,
          failedReason: err instanceof Error ? err.message : String(err),
        },
      });
      throw err;
    }

    // The debit above is a reservation. If the transfer never happens it has to
    // be given back, or the creator's money is simply gone: it left their
    // available balance, landed in platform cash, and no payout exists to
    // explain it. Nothing undid it before, and the withdrawal stayed PENDING
    // forever with no way to tell it apart from one still in flight.
    /**
     * The matching key is written **before** the transfer, not after.
     *
     * It used to be written from the response. Cashfree deduplicates on the
     * `transfer_id` we send, so we already know it — and if the process died
     * between the provider accepting the transfer and that write, the
     * withdrawal had no `providerTxId` at all. The settlement webhook could not
     * find it, the failure webhook could not find it either, and the creator's
     * money was gone at the provider with a PENDING row and nothing to join
     * them on.
     */
    const transferKey = `withdrawal:${withdrawal.id}`;
    const expectedRef = this.payments.transferRefFor(transferKey);
    await this.prisma.withdrawal.update({
      where: { id: withdrawal.id },
      data: { providerTxId: expectedRef, processedAt: new Date() },
    });

    /** Puts the reservation back and closes the row. Shared by both failure paths. */
    const reverseReservation = async (reason: string) => {
      await this.ledger.post({
        idempotencyKey: `withdrawal-reversal:${withdrawal.id}`,
        description: 'Payout failed; reservation returned',
        refType: 'withdrawal',
        refId: withdrawal.id,
        legs: [
          { accountId: cash, direction: LedgerDirection.DEBIT, amount: minor },
          { accountId: available, direction: LedgerDirection.CREDIT, amount: minor },
        ],
      });
      await this.prisma.withdrawal.update({
        where: { id: withdrawal.id },
        data: { status: TransactionStatus.FAILED, failedReason: reason },
      });
    };

    let transfer: { providerRef: string; status: string };
    try {
      transfer = await this.payments.createTransfer({
        money: { amount: minor, currency: 'INR' },
        destinationAccountId: wallet.payoutAccountId,
        description: 'Creator payout',
        // Same key as the ledger posting, so a retry cannot transfer twice.
        idempotencyKey: transferKey,
      });
    } catch (err) {
      await reverseReservation(err instanceof Error ? err.message : String(err));
      throw err;
    }

    /**
     * A refusal can arrive as HTTP 200.
     *
     * Cashfree answers `{ status: "REJECTED" }` with a successful HTTP status,
     * so the adapter returns `status: 'failed'` without throwing — and only the
     * `catch` above reversed anything. The reservation stayed debited, the
     * wallet cache was decremented below, and the row sat PENDING waiting for a
     * settlement webhook that is never coming, because the transfer was
     * refused. Treated exactly like a thrown failure.
     */
    if (transfer.status === 'failed') {
      await reverseReservation('The provider refused the transfer. The amount is back in your balance.');
      throw new BadRequestException(
        'The payout was refused by the provider. The amount is back in your balance.',
      );
    }

    await this.prisma.$transaction([
      this.prisma.transaction.create({
        data: {
          userId,
          walletId: wallet.id,
          type: TransactionType.PAYOUT,
          /**
           * PENDING, because the money has not landed.
           *
           * This said COMPLETED, written the moment Cashfree *accepted* the
           * transfer — which is a queue acknowledgement, not a settlement. The
           * withdrawal row beside it correctly stayed PENDING until the
           * `payout.paid` webhook, so the same payout read as "completed" in
           * the creator's transaction list and "pending" in their withdrawals,
           * and a transfer that failed asynchronously left a COMPLETED row for
           * money that came straight back. Exactly the mistake escrow funding
           * used to make in the other direction.
           */
          status: TransactionStatus.PENDING,
          // BigInt throughout. Prisma types these columns as `bigint | number`,
          // so passing the raw request number compiles and quietly relies on
          // the caller having sent paise — the same gap that produced a
          // hundredfold error once already.
          amount: -minor,
          fee: 0n,
          netAmount: -minor,
          description: `Payout to bank account`,
          provider: 'CASHFREE',
          providerTxId: transfer.providerRef,
        },
      }),
      this.prisma.wallet.update({
        where: { id: wallet.id },
        data: {
          balance: { decrement: minor },
          totalWithdrawn: { increment: minor },
        },
      }),
    ]);

    // Paise, matching getBalance and releaseEscrow. This returned rupees while
    // the balance beside it returned paise, so the app had to know which call
    // spoke which unit.
    return { transferId: transfer.providerRef, amount: minor };
  }
}
