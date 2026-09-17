import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  DisputeStatus,
  EscrowStatus,
  LedgerAccountType,
  LedgerDirection,
  Prisma,
  TransactionStatus,
  TransactionType,
  UserRole,
  NotificationType,
} from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { PrismaService } from '../common/prisma.service';
import { fromMinor, rupees } from '../common/money';
import { LedgerService } from '../ledger/ledger.service';
import { RefundsService } from '../refunds/refunds.service';
import { OPEN_DISPUTE_STATUSES, canTransition } from './dispute-state';
import { withholdOnDisputeAward } from './dispute-math';
import { deductionPeriodOf } from '../tax/withholding';
import { clampTake } from '../common/pagination';

/**
 * Disputes over escrowed money.
 *
 * The thing that makes this different from contracts: a dispute is the only
 * place where someone who is *not* a party decides where money goes. That is
 * the whole risk surface, so authorization is asserted here rather than left
 * to the controller's guard — the same reasoning that put the brand check
 * inside `releaseEscrow` instead of on the route.
 *
 * How much is actually still held is read from the ledger, not from the escrow
 * row. `Escrow` has a `PARTIAL_RELEASE` status but no column recording how much
 * was released, so the row cannot answer "what is left"; the postings can, and
 * the ledger is the authoritative record anyway.
 *
 * Amounts are paise.
 */

export type DisputeFiling = {
  escrowId: string;
  reason: string;
  evidence?: Prisma.InputJsonValue;
};

export type DisputeResolution = {
  /** Paise returned to the brand. Refunded through the provider. */
  amountBrand: number;
  /** Paise credited to the creator's available balance. */
  amountCreator: number;
  resolution: string;
};

export type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

type Caller = { id: string; role: UserRole };

@Injectable()
export class DisputesService {
  private readonly log = new Logger(DisputesService.name);

  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
    private audit: AuditService,
    private refunds: RefundsService,
    private notifier: DealNotifier,
  ) {}

  /** Disputes the caller is party to. Admins see all of them. */
  async findAll(caller: Caller, status?: DisputeStatus, cursor?: string, take?: number) {
    return this.prisma.dispute.findMany({
      where: {
        ...(this.isStaff(caller) ? {} : { OR: [{ filedBy: caller.id }, { against: caller.id }] }),
        ...(status && { status }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: this.parties,
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
  }

  async findById(id: string, caller: Caller) {
    const dispute = await this.prisma.dispute.findUnique({ where: { id }, include: this.parties });
    if (!dispute) throw new NotFoundException('Dispute not found');
    this.assertVisible(dispute, caller);
    return dispute;
  }

  /** Everything that has happened to this dispute. */
  async history(id: string, caller: Caller) {
    await this.findById(id, caller);
    return this.audit.history('dispute', id);
  }

  /**
   * A party to an escrow disputes it.
   *
   * Filing closes the escrow to release in the same transaction. Without that,
   * the brand can keep releasing while the dispute is open and there is
   * nothing left to award by the time anyone reviews it.
   */
  async file(userId: string, input: DisputeFiling, ctx: ActorContext = {}) {
    if (!input.reason?.trim()) throw new BadRequestException('A dispute needs a reason');

    const escrow = await this.prisma.escrow.findUnique({ where: { id: input.escrowId } });
    if (!escrow) throw new NotFoundException('Escrow not found');
    // Same convention as contracts: a non-party is told it does not exist,
    // rather than that they may not touch it.
    if (escrow.brandId !== userId && escrow.creatorId !== userId) {
      throw new NotFoundException('Escrow not found');
    }
    /**
     * A dispute freezes money, so there has to be money.
     *
     * This only refused RELEASED and REFUNDED, which let a dispute be filed
     * against a PENDING_PAYMENT escrow — one where the brand has opened a
     * checkout and not paid. Filing set it to DISPUTED, and the funding webhook
     * that arrived afterwards claims only rows still in PENDING_PAYMENT, so it
     * changed nothing: the brand's money reached the provider, the escrow never
     * became FUNDED, and the deal could never be released. Naming the allowed
     * states rather than the forbidden ones means a new EscrowStatus cannot
     * quietly become disputable.
     */
    const DISPUTABLE = [
      EscrowStatus.FUNDED,
      EscrowStatus.PARTIAL_RELEASE,
      EscrowStatus.DISPUTED,
    ] as const;
    if (!DISPUTABLE.includes(escrow.status as (typeof DISPUTABLE)[number])) {
      throw new BadRequestException(
        escrow.status === EscrowStatus.PENDING_PAYMENT
          ? 'This escrow has not been paid yet, so there is nothing held to dispute'
          : 'This escrow is already settled, so there is nothing held to dispute',
      );
    }

    const existing = await this.prisma.dispute.findFirst({
      where: { escrowId: escrow.id, status: { in: OPEN_DISPUTE_STATUSES } },
    });
    if (existing) throw new BadRequestException('This escrow already has an open dispute');

    const against = escrow.brandId === userId ? escrow.creatorId : escrow.brandId;

    /*
     * The check above is a read outside this transaction, so two parties filing
     * at once both passed it. `Dispute_one_open_per_escrow` now refuses the
     * second, and this turns that refusal into the same sentence the check
     * gives — losing a race and arriving second should read identically to a
     * caller, not as a 500.
     */
    const filed = await this.prisma.$transaction(async (tx) => {
      const dispute = await tx.dispute.create({
        data: {
          campaignId: escrow.campaignId,
          escrowId: escrow.id,
          filedBy: userId,
          against,
          reason: input.reason.trim(),
          evidence: input.evidence ?? [],
          status: DisputeStatus.OPEN,
        },
        include: this.parties,
      });

      // Holds the escrow shut. Note this overwrites PARTIAL_RELEASE — what was
      // already released is still derivable from the postings, which is where
      // the remaining balance is read from anyway.
      await tx.escrow.update({
        where: { id: escrow.id },
        data: { status: EscrowStatus.DISPUTED },
      });

      await this.audit.recordIn(tx, {
        userId,
        action: 'dispute.filed',
        resourceType: 'dispute',
        resourceId: dispute.id,
        metadata: { escrowId: escrow.id, against },
        ...ctx,
      });

      return dispute;
    }).catch((err) => {
      if (this.isOpenDisputeConflict(err)) {
        throw new BadRequestException('This escrow already has an open dispute');
      }
      throw err;
    });

    /**
     * The other party's money just froze; they should not find out by trying
     * to release it.
     */
    await this.notifier.notify({
      userId: against,
      key: `dispute.filed:${filed.id}`,
      type: NotificationType.SYSTEM,
      title: 'A dispute was raised on your deal',
      body: 'The escrow is frozen until it is resolved. Open the dispute to add your side — every deliverable version and comment is on record.',
      data: { disputeId: filed.id, escrowId: escrow.id },
      // The party being disputed against is who this needs to reach, and whose
      // own rules should run on it.
      automation: { trigger: 'dispute.opened', ownerId: against, counterpartyId: userId },
    });

    return filed;
  }

  /** The partial unique index refusing a second open dispute on one escrow. */
  private isOpenDisputeConflict(err: unknown): boolean {
    return (
      typeof err === 'object' &&
      err !== null &&
      (err as { code?: string }).code === 'P2002' &&
      String((err as { meta?: { target?: unknown } }).meta?.target ?? '').includes(
        'Dispute_one_open_per_escrow',
      )
    );
  }

  /** Moves a dispute through the states that do not touch money. */
  async transition(id: string, caller: Caller, to: DisputeStatus, ctx: ActorContext = {}) {
    const dispute = await this.prisma.dispute.findUnique({ where: { id } });
    if (!dispute) throw new NotFoundException('Dispute not found');
    this.assertVisible(dispute, caller);

    // A decision is not a status change: it moves money, so it goes through
    // resolve() where the amounts are checked. Allowing it here would be the
    // way around every balance check in this file.
    if (to === DisputeStatus.RESOLVED_BRAND || to === DisputeStatus.RESOLVED_CREATOR) {
      throw new BadRequestException('Resolve the dispute with an award instead of setting its status');
    }

    // The filer may withdraw their own dispute; everything else is staff work.
    const withdrawing = to === DisputeStatus.CLOSED && dispute.status === DisputeStatus.OPEN;
    if (withdrawing) {
      if (dispute.filedBy !== caller.id && !this.isStaff(caller)) {
        throw new ForbiddenException('Only the party that filed this dispute can withdraw it');
      }
    } else if (!this.isStaff(caller)) {
      throw new ForbiddenException('Only staff can review or escalate a dispute');
    }

    this.assertTransition(dispute.status, to);

    const moved = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.dispute.update({
        where: { id },
        data: { status: to },
        include: this.parties,
      });

      // Withdrawing releases the hold — the escrow goes back to being a normal
      // funded escrow. Closing after a resolution does not, because resolve()
      // has already set the escrow to its settled state.
      if (withdrawing) {
        /**
         * Back to what it was, which is not always FUNDED.
         *
         * This always wrote FUNDED. An escrow that was PARTIAL_RELEASE when the
         * dispute froze it came back claiming the whole creator amount was
         * still held, while `releasedAmount` said otherwise — a combination no
         * other code expects, and one that reads as "nothing released yet" to
         * anything checking status rather than the column.
         *
         * Derived from `releasedAmount` rather than stored, so it cannot drift
         * from the number that actually decides what is left.
         */
        const held = await tx.escrow.findUnique({
          where: { id: dispute.escrowId },
          select: { releasedAmount: true },
        });
        await tx.escrow.update({
          where: { id: dispute.escrowId },
          data: {
            status:
              (held?.releasedAmount ?? 0n) > 0n ? EscrowStatus.PARTIAL_RELEASE : EscrowStatus.FUNDED,
          },
        });
      }

      await this.audit.recordIn(tx, {
        userId: caller.id,
        action: withdrawing ? 'dispute.withdrawn' : `dispute.${to.toLowerCase()}`,
        resourceType: 'dispute',
        resourceId: id,
        changes: { before: { status: dispute.status }, after: { status: to } },
        ...ctx,
      });

      return updated;
    });

    /**
     * A withdrawal unfreezes the escrow, and the other side is the one it was
     * frozen against.
     *
     * `dispute.filed` tells them their money just froze, precisely so they do
     * not find out by trying to release it. Nothing told them when it thawed —
     * so the same person went on believing the deal was stuck.
     */
    if (withdrawing) {
      await this.notifier.notify({
        userId: dispute.against,
        key: `dispute.withdrawn:${id}`,
        type: NotificationType.SYSTEM,
        title: 'The dispute on your deal was withdrawn',
        body: 'The escrow is no longer frozen and the deal carries on as it was.',
        data: { disputeId: id, escrowId: dispute.escrowId },
      });
    }

    return moved;
  }

  /**
   * Staff award the escrowed money.
   *
   * The two sides settle differently, and conflating them would misstate where
   * the money is:
   *
   *   - The creator's share is an internal move, so it posts immediately:
   *     out of ESCROW_HELD, into their available balance.
   *   - The brand's share has to leave through the payment provider. It stays
   *     in ESCROW_HELD until the `refund.succeeded` webhook confirms the cash
   *     actually left, which is the posting that already exists for refunds.
   *     Crediting it here would record cash as returned before it had moved.
   */
  async resolve(id: string, caller: Caller, award: DisputeResolution, ctx: ActorContext = {}) {
    if (!this.isStaff(caller)) {
      throw new ForbiddenException('Only staff can resolve a dispute');
    }
    if (!award.resolution?.trim()) {
      throw new BadRequestException('A resolution needs to say what was decided and why');
    }
    for (const [name, value] of [
      ['brand', award.amountBrand],
      ['creator', award.amountCreator],
    ] as const) {
      if (!Number.isInteger(value) || value < 0) {
        throw new BadRequestException(`The ${name} award must be a whole number of paise, zero or more`);
      }
    }

    const dispute = await this.prisma.dispute.findUnique({
      where: { id },
      include: { escrow: true },
    });
    if (!dispute) throw new NotFoundException('Dispute not found');

    const decision =
      award.amountCreator >= award.amountBrand
        ? DisputeStatus.RESOLVED_CREATOR
        : DisputeStatus.RESOLVED_BRAND;
    this.assertTransition(dispute.status, decision);

    /*
      * From the ledger, refunds included.
      *
      * This called a local `heldFor` that summed only `refType: 'escrow'`
      * debits and took the opening balance from `escrow.amount`. A dispute
      * refund posts under `refType: 'refund'`, so it was invisible: once a
      * first dispute had been resolved in the brand's favour and its refund was
      * travelling, a second dispute on the same escrow was shown the whole pot
      * again — and awarding it paid out money that had already gone.
      */
     const held = await this.ledger.heldAgainstEscrow(dispute.escrow.id);
    if (held <= 0n) {
      throw new BadRequestException('Nothing is held against this escrow any more');
    }

    const toBrand = BigInt(award.amountBrand);
    const toCreator = BigInt(award.amountCreator);
    // The award must dispose of the whole hold. A split that does not add up
    // leaves a remainder in ESCROW_HELD belonging to nobody, which is exactly
    // the kind of gap the ledger exists to make impossible.
    if (toBrand + toCreator !== held) {
      throw new BadRequestException(
        `The award must add up to the ${fromMinor(held)} still held; got ${fromMinor(toBrand + toCreator)}`,
      );
    }
    // Refusing early beats resolving a dispute whose brand share can never be
    // paid out — the row would say settled while the money sat in escrow.
    if (toBrand > 0n && !dispute.escrow.paymentIntentId) {
      throw new BadRequestException(
        'This escrow has no recorded payment to refund against, so the brand share cannot be returned',
      );
    }

    // The refund goes first, and the order is the point.
    //
    // It is the only step that leaves this process, so it is the only one that
    // can fail for reasons nothing here controls. Doing it after the ledger
    // move is how a resolution ends with the creator paid, the brand not
    // refunded, and the dispute still sitting in UNDER_REVIEW — which is what
    // happened the first time this ran against a server with no provider credentials.
    // Failing here instead leaves nothing moved and the dispute retryable.
    //
    // Both calls are keyed on the dispute, so retrying after a partial failure
    // repeats neither the refund nor the posting.
    /**
     * Through the shared refund service, which records it before asking.
     *
     * This called the provider directly and wrote nothing down. Once the
     * settlement webhook was hardened to require a durable `Refund` row, every
     * dispute refunded to a brand asked Cashfree for real money and then failed
     * its own webhook forever — the money left the provider and ESCROW_HELD was
     * never debited. Cancellation had the row; this path did not; the split was
     * the bug. There is one refund state machine now.
     */
    if (toBrand > 0n) {
      await this.refunds.request({
        escrowId: dispute.escrow.id,
        providerRef: dispute.escrow.paymentIntentId,
        amount: toBrand,
        currency: dispute.escrow.currency,
        idempotencyKey: `dispute-refund:${id}`,
        reason: award.resolution.trim(),
        actorId: caller.id,
      });
    }

    /**
     * The creator's award, less the deduction that is not the platform's to
     * waive.
     *
     * A disputed deal earns Instilify nothing — the fee is inside the hold and
     * is awarded away with everything else, and no commission means no GST. The
     * s.194-O deduction is different: it came out of the creator's own money at
     * funding and is owed to the department against their PAN. Paying it to
     * whoever won the dispute meant the creator could never claim it and the
     * department was never paid, while `escrow.tdsAmount` went on claiming a
     * deduction that had not happened. See `dispute-math.ts`.
     *
     * The award still disposes of the whole hold: `creatorReceives + tdsWithheld`
     * is exactly `toCreator`, so the total leaving ESCROW_HELD is unchanged.
     */
    const withheld = withholdOnDisputeAward(
      {
        creatorAmount: dispute.escrow.creatorAmount,
        releasedAmount: dispute.escrow.releasedAmount,
        tdsAmount: dispute.escrow.tdsAmount,
        tdsBps: dispute.escrow.tdsBps,
      },
      toCreator,
    );
    if (withheld.capped) {
      // Not recoverable from here: tax can only come out of money that is
      // moving. Logged because the difference is a real liability the company
      // still owes and nothing else in the system will notice it.
      this.log.warn(
        `Dispute ${id}: TDS owed on escrow ${dispute.escrow.id} exceeds the ${fromMinor(toCreator)} ` +
          `awarded to the creator, so only ${fromMinor(withheld.tdsWithheld)} could be withheld`,
      );
    }

    if (toCreator > 0n) {
      const escrowAcct = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD });
      const creatorAcct = await this.ledger.accountFor({
        type: LedgerAccountType.USER_AVAILABLE,
        userId: dispute.escrow.creatorId,
      });

      /**
       * The deduction and the payout commit together, with the return's copy
       * of the deduction beside them.
       *
       * Two postings rather than one net figure: the ledger has to be able to
       * say how much of the award was tax, and a single line for
       * `creatorReceives` would leave the difference unexplained in an account
       * that must reconcile.
       */
      const profile =
        withheld.tdsWithheld > 0n
          ? await this.prisma.taxProfile.findUnique({
              where: { userId: dispute.escrow.creatorId },
              select: { panLast4: true },
            })
          : null;

      await this.prisma.$transaction(async (tx) => {
        if (withheld.creatorReceives > 0n) {
          await this.ledger.post(
            {
              idempotencyKey: `dispute-award:${id}`,
              description: 'Disputed escrow awarded to creator',
              refType: 'escrow',
              refId: dispute.escrow.id,
              legs: [
                { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: withheld.creatorReceives },
                { accountId: creatorAcct, direction: LedgerDirection.CREDIT, amount: withheld.creatorReceives },
              ],
            },
            tx,
          );
        }

        if (withheld.tdsWithheld > 0n) {
          const tdsAcct = await this.ledger.accountFor({ type: LedgerAccountType.TDS_PAYABLE }, tx);
          await this.ledger.post(
            {
              idempotencyKey: `dispute-tds:${id}`,
              description: 'TDS withheld under s.194-O on a disputed award',
              refType: 'escrow',
              refId: dispute.escrow.id,
              legs: [
                { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: withheld.tdsWithheld },
                { accountId: tdsAcct, direction: LedgerDirection.CREDIT, amount: withheld.tdsWithheld },
              ],
            },
            tx,
          );

          // Anchored to when the escrow withheld, not to when staff resolved
          // the dispute: the rate was chosen against a year-to-date measured on
          // `fundedAt`, so the deduction has to be filed on the same return.
          const period = deductionPeriodOf(dispute.escrow.fundedAt, new Date());
          await tx.tdsRecord.createMany({
            data: [
              {
                deducteeId: dispute.escrow.creatorId,
                escrowId: dispute.escrow.id,
                panLast4: profile?.panLast4 ?? null,
                // What the creator was actually credited across the deal: the
                // award plus anything released before the dispute.
                grossAmount: toCreator + dispute.escrow.releasedAmount,
                rateBps: dispute.escrow.tdsBps,
                tdsAmount: withheld.tdsWithheld,
                currency: dispute.escrow.currency,
                financialYear: period.financialYear,
                quarter: period.quarter,
              },
            ],
            skipDuplicates: true,
          });
        }
      });
    }

    const resolved = await this.prisma.$transaction(async (tx) => {
      /**
       * Claim the dispute, rather than assume the status read at the top still
       * holds.
       *
       * Everything above this is idempotent by key — the refund on
       * `dispute-refund:<id>`, the postings on `dispute-award:<id>` and
       * `dispute-tds:<id>` — and the money was never the exposure. This was.
       * Two staff resolving at the same moment both read UNDER_REVIEW, both
       * passed `assertTransition`, and both arrived here, where the wallet
       * increment and the `Transaction` row are written unconditionally. The
       * ledger would have been credited once and the cache twice, which is
       * precisely the drift the comment on that increment exists to prevent,
       * reached by a different route. A double-click on "resolve" is enough.
       *
       * `status: dispute.status` is a compare-and-set against the value the
       * transition was actually checked against, so the loser writes nothing.
       */
      const claimed = await tx.dispute.updateMany({
        where: { id, status: dispute.status },
        data: {
          status: decision,
          resolution: award.resolution.trim(),
          amountBrand: toBrand,
          amountCreator: toCreator,
          resolvedBy: caller.id,
          resolvedAt: new Date(),
        },
      });
      if (claimed.count === 0) return null;

      const updated = await tx.dispute.findUniqueOrThrow({
        where: { id },
        include: this.parties,
      });

      /**
       * REFUNDED is not ours to declare.
       *
       * This wrote REFUNDED the moment the provider *accepted* the refund
       * request, which is a queue acknowledgement and not a settlement — the
       * same mistake the payout path already corrected when it stopped writing
       * COMPLETED on `createTransfer`. An escrow marked REFUNDED while money is
       * still held reads as finished to every other part of the system, and the
       * integrity checker rightly calls it stranded.
       *
       * When nothing goes back to the brand, the deal really is over here and
       * RELEASED is correct. When something does, the escrow stays DISPUTED
       * until `refund.succeeded` says the money actually left — that handler
       * writes REFUNDED, in the same breath as the ledger posting.
       */
      await tx.escrow.update({
        where: { id: dispute.escrow.id },
        data: {
          ...(toBrand === 0n && { status: EscrowStatus.RELEASED }),
          releasedAt: toCreator > 0n ? new Date() : undefined,
        },
      });

      if (toCreator > 0n) {
        const wallet = await tx.wallet.upsert({
          where: { userId: dispute.escrow.creatorId },
          create: { userId: dispute.escrow.creatorId },
          update: {},
        });

        /**
         * The wallet cache has to move with the ledger.
         *
         * The award posted to the ledger and wrote a transaction row, and left
         * `wallet.balance` untouched — so the two books disagreed by exactly
         * the awarded amount from that moment on. No money was lost: payouts
         * check the ledger, so a creator could still withdraw it. But
         * `getBalance` reads this column, so the app showed them less than they
         * had, which is the kind of discrepancy that ends in a support thread
         * nobody can win. `releaseEscrow` has always kept the two in step; this
         * did not.
         */
        /**
         * The **net** award, because that is what the ledger credited.
         *
         * Incrementing by the gross would put the cache ahead of the ledger by
         * exactly the deduction, which `getBalance` reports as drift on every
         * read from then on — and the creator would be shown money that no
         * payout could ever find.
         */
        await tx.wallet.update({
          where: { id: wallet.id },
          data: {
            balance: { increment: withheld.creatorReceives },
            totalEarned: { increment: withheld.creatorReceives },
          },
        });

        await tx.transaction.create({
          data: {
            userId: dispute.escrow.creatorId,
            walletId: wallet.id,
            type: TransactionType.ESCROW_RELEASE,
            status: TransactionStatus.COMPLETED,
            // Gross awarded, what was withheld from it, and what landed. The
            // `fee` column carries the deduction so the statement can explain
            // the difference rather than showing two numbers that disagree.
            amount: toCreator,
            fee: withheld.tdsWithheld,
            netAmount: withheld.creatorReceives,
            description: 'Disputed escrow awarded',
            referenceType: 'dispute',
            referenceId: id,
          },
        });
      }

      await this.audit.recordIn(tx, {
        userId: caller.id,
        action: 'dispute.resolved',
        resourceType: 'dispute',
        resourceId: id,
        changes: {
          before: { status: dispute.status },
          after: { status: decision, amountBrand: toBrand.toString(), amountCreator: toCreator.toString() },
        },
        metadata: { escrowId: dispute.escrow.id, held: held.toString() },
        ...ctx,
      });

      return updated;
    });

    // The loser of that race. A 409 rather than a 500: a race is an expected
    // outcome here and the caller has to be able to tell it from a fault.
    if (!resolved) {
      throw new ConflictException('That dispute has already been resolved.');
    }

    /**
     * Both sides, once the split has actually committed.
     *
     * Filing a dispute notified the other party, on the reasoning that their
     * money had just frozen and they should not find out by trying to release
     * it. Resolving it — the moment that money is actually divided and the
     * escrow closes — notified nobody. It was audited and nothing more, so the
     * person who raised the dispute and the person whose money it was both
     * learned the outcome only by going to look.
     *
     * Sent after the transaction, like the filing notice: a notification for a
     * split that then rolled back would be worse than none.
     *
     * The amount named is the reader's own share. `DealNotifier` deduplicates
     * per recipient, so one key serves both without the second being dropped
     * as a repeat.
     */
    const outcome = { disputeId: id, escrowId: dispute.escrow.id };
    await this.notifier.notify({
      userId: dispute.escrow.creatorId,
      key: `dispute.resolved:${id}`,
      type: NotificationType.SYSTEM,
      title: 'The dispute on your deal was resolved',
      body:
        (withheld.tdsWithheld > 0n
          ? `${rupees(toCreator)} of what was held goes to you, less ${rupees(withheld.tdsWithheld)} ` +
            `deducted as TDS under s.194-O — ${rupees(withheld.creatorReceives)} has reached your balance. `
          : `${rupees(toCreator)} of what was held goes to you. `) +
        'The decision is on the dispute, with the reason given.',
      data: outcome,
    });
    await this.notifier.notify({
      userId: dispute.escrow.brandId,
      key: `dispute.resolved:${id}`,
      type: NotificationType.SYSTEM,
      title: 'The dispute on your deal was resolved',
      body:
        `${rupees(toBrand)} of what was held comes back to you. ` +
        'The decision is on the dispute, with the reason given.',
      data: outcome,
    });

    return resolved;
  }

  /**
   * What is still held against an escrow, per the ledger.
   *
   * Funding credits ESCROW_HELD with the full amount; every release debits it
   * with `refId` set to the escrow. So the remainder is the funded amount less
   * what has been debited against that reference.
   */
  /*
   * `heldFor` was here.
   *
   * It summed `ESCROW_HELD` debits filtered to `refType: 'escrow'` and
   * subtracted them from `escrow.amount`. Both halves were wrong: refunds post
   * under `refType: 'refund'` and were never counted, and the opening balance
   * came from a column rather than from the funding posting. `LedgerService`
   * owns the one implementation now — two answers to "what is held" is the
   * shape of every double-spend in this domain.
   */


  private isStaff(caller: Caller) {
    return caller.role === UserRole.ADMIN || caller.role === UserRole.SUPER_ADMIN;
  }

  private assertVisible(dispute: { filedBy: string; against: string }, caller: Caller) {
    if (this.isStaff(caller)) return;
    if (dispute.filedBy !== caller.id && dispute.against !== caller.id) {
      throw new NotFoundException('Dispute not found');
    }
  }

  private assertTransition(from: DisputeStatus, to: DisputeStatus) {
    if (!canTransition(from, to)) {
      throw new BadRequestException(`A ${from} dispute cannot become ${to}`);
    }
  }

  private readonly parties = {
    filer: { select: { id: true, name: true, handle: true, avatarUrl: true } },
    target: { select: { id: true, name: true, handle: true, avatarUrl: true } },
    campaign: { select: { id: true, title: true } },
    /**
     * What is still held, so an award can be checked before it is sent.
     *
     * `resolve` requires the split to add up to exactly what remains, and the
     * dispute payload carried no amount at all — so the only way to learn the
     * figure was to submit a wrong one and read the rejection. Staff were
     * being asked to divide a number they had not been shown.
     *
     * A projection, not a change to how any of it is calculated: these are the
     * same fields the escrow already stores.
     */
    escrow: {
      select: {
        id: true,
        status: true,
        amount: true,
        platformFee: true,
        creatorAmount: true,
        releasedAmount: true,
        currency: true,
      },
    },
  };
}
