import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ContractStatus, EscrowStatus, NotificationType, Prisma } from '@prisma/client';
import { createHash } from 'crypto';

import { AuditService } from '../audit/audit.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { PrismaService } from '../common/prisma.service';
import { ContractTemplatesService } from './templates.service';
import { canTransition } from './contract-state';
import { clampTake } from '../common/pagination';
import { ScheduledTaskService } from '../scheduler/scheduled-task.service';
import { key } from '../scheduler/task-registry';
import { fromMinor, rupees } from '../common/money';

/**
 * Contracts between a brand and a creator.
 *
 * **These are not e-signatures.** The schema has `brandSignature` and
 * `creatorSignature` columns, and it would be easy to present them as legally
 * binding. They are not, and this service does not claim otherwise: what is
 * recorded is that a named, authenticated party pressed accept at a given time
 * from a given address. That is a *record of acceptance*. Making it binding
 * would need identity verification, tamper-evident storage and, in India,
 * compliance with the IT Act's requirements for electronic signatures — none
 * of which exist here. The API says `acceptedAt`, not `signedAt`, for that
 * reason.
 *
 * Amounts are paise, like everywhere else.
 */

export type ContractDraft = {
  creatorId: string;
  title: string;
  content: string;
  totalAmount: number;
  campaignId?: string;
  terms?: Prisma.InputJsonValue;
  startDate?: string;
  endDate?: string;
  /**
   * Which template this was drafted from, recorded for provenance only.
   *
   * The BODY is still copied into `content` at draft time and is what binds.
   * Deleting or editing the template afterwards must never change the words a
   * party accepted, so nothing here reads back through this pointer.
   */
  templateId?: string;
};

export type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

/**
 * A fingerprint of the commercial terms.
 *
 * Only the fields that decide what somebody is agreeing to. Deliberately not
 * the whole row: timestamps and view markers change without the deal changing,
 * and a hash that moves for those reasons would cry wolf until nobody checked
 * it.
 */
function hashTerms(c: {
  title: string;
  content: string;
  totalAmount: bigint;
  currency: string;
  startDate: Date | null;
  endDate: Date | null;
  terms: unknown;
}): string {
  const material = JSON.stringify({
    title: c.title,
    content: c.content,
    totalAmount: c.totalAmount.toString(),
    currency: c.currency,
    startDate: c.startDate?.toISOString() ?? null,
    endDate: c.endDate?.toISOString() ?? null,
    terms: c.terms ?? {},
  });
  return createHash('sha256').update(material).digest('hex');
}

@Injectable()
export class ContractsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private tasks: ScheduledTaskService,
    private notifier: DealNotifier,
    private templates: ContractTemplatesService,
  ) {}

  /** Contracts this user is a party to. Nobody else can list them. */
  async findAll(userId: string, status?: ContractStatus, cursor?: string, take?: number) {
    return this.prisma.contract.findMany({
      where: {
        OR: [{ brandId: userId }, { creatorId: userId }],
        ...(status && { status }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      // Capped so a party with thousands of contracts cannot pull them all in
      // one request; cursor forward from the last id for the next page.
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: {
        brand: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        creator: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        campaign: { select: { id: true, title: true } },
      },
    });
  }

  async findById(id: string, userId: string) {
    const contract = await this.prisma.contract.findUnique({
      where: { id },
      include: {
        brand: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        creator: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        campaign: { select: { id: true, title: true } },
      },
    });
    if (!contract) throw new NotFoundException('Contract not found');
    this.assertParty(contract, userId);

    /**
     * Reading it is what records that it was seen.
     *
     * A sender's real question is "have they looked at it yet", and the answer
     * has to come from an actual read rather than being inferred from a
     * status. Only counts once, and only for the party who did not send it —
     * a brand opening its own draft is not the other side viewing it.
     */
    const isBrand = contract.brandId === userId;
    const alreadySeen = isBrand ? contract.viewedByBrandAt : contract.viewedByCreatorAt;
    if (!alreadySeen && contract.status !== ContractStatus.DRAFT) {
      const now = new Date();
      await this.prisma.contract.updateMany({
        where: { id, ...(isBrand ? { viewedByBrandAt: null } : { viewedByCreatorAt: null }) },
        data: isBrand ? { viewedByBrandAt: now } : { viewedByCreatorAt: now },
      });
      return { ...contract, ...(isBrand ? { viewedByBrandAt: now } : { viewedByCreatorAt: now }) };
    }
    return contract;
  }

  /**
   * A brand drafts a contract for a creator.
   *
   * The brand is taken from the session, never the body — otherwise anyone
   * could author a contract in someone else's name.
   */
  async create(brandId: string, data: ContractDraft, ctx: ActorContext = {}) {
    if (!data.title?.trim()) throw new BadRequestException('A contract needs a title');
    if (!data.content?.trim()) throw new BadRequestException('A contract needs terms');
    if (data.creatorId === brandId) throw new BadRequestException('You cannot contract with yourself');
    if (!Number.isInteger(data.totalAmount) || data.totalAmount <= 0) {
      throw new BadRequestException('Total must be a whole number of paise greater than zero');
    }

    const creator = await this.prisma.user.findUnique({ where: { id: data.creatorId }, select: { id: true } });
    if (!creator) throw new NotFoundException('That creator does not exist');

    // `campaignId` came straight from the body. Any brand could attach a
    // contract to any campaign, including one it had nothing to do with —
    // verified live: an unrelated brand got a 201 and the row stored the
    // victim's campaign id. Nothing leaked outward, because campaign detail
    // does not return contracts; but it pollutes another brand's campaign, and
    // the agreed-price check below keys off exactly this field, so an
    // unchecked campaignId would become a way to reach into someone else's
    // deal.
    if (data.campaignId) {
      await this.assertOwnCampaign(data.campaignId, brandId);
      await this.assertMatchesAgreedPrice(data.campaignId, data.creatorId, BigInt(data.totalAmount));
    }

    /**
     * And the template has to be one this brand may see.
     *
     * `templateId` was stored unchecked and handed to `countUse` below, which
     * increments `usageCount` on the row — so any brand could inflate another
     * organisation's template counter, and `list()` orders by exactly that
     * number. Nothing leaked; a private template's body is still refused by
     * `get`. It is their shelf being reordered by somebody who cannot read it.
     *
     * `get` already carries the visibility rule — this org's own templates plus
     * the platform defaults — and throws NotFound for anything else, so it is
     * reused rather than restated.
     */
    if (data.templateId) await this.templates.get(brandId, data.templateId);

    const start = data.startDate ? new Date(data.startDate) : null;
    const end = data.endDate ? new Date(data.endDate) : null;
    if (start && end && end < start) {
      throw new BadRequestException('The end date cannot be before the start date');
    }

    const contract = await this.prisma.contract.create({
      data: {
        brandId,
        creatorId: data.creatorId,
        campaignId: data.campaignId,
        templateId: data.templateId ?? null,
        title: data.title.trim(),
        content: data.content,
        terms: data.terms ?? {},
        totalAmount: BigInt(data.totalAmount),
        status: ContractStatus.DRAFT,
        startDate: start,
        endDate: end,
      },
    });

    /**
     * Counted here, where a contract is actually drafted from a template — the
     * one place that means "this form of words gets used" rather than "somebody
     * opened it". `list()` orders by this number, and it had stayed at zero
     * because nothing ever called it.
     *
     * Failure is swallowed inside `countUse`: a deleted template must never
     * fail the contract that was drafted from it.
     */
    if (data.templateId) await this.templates.countUse(data.templateId);

    await this.audit.record({
      userId: brandId,
      action: 'contract.created',
      resourceType: 'contract',
      resourceId: contract.id,
      ...ctx,
    });
    return contract;
  }

  /**
   * Edits, allowed only while the contract is still a draft.
   *
   * Once it has gone out for acceptance, changing the text underneath the
   * other party is the thing to prevent — they accepted a specific document.
   */
  async update(id: string, userId: string, data: Partial<ContractDraft>, ctx: ActorContext = {}) {
    const contract = await this.prisma.contract.findUnique({ where: { id } });
    if (!contract) throw new NotFoundException('Contract not found');
    // Before anything that describes the row. Otherwise the status check below
    // tells a stranger both that the contract exists and roughly where it is in
    // its lifecycle. The creator falls through to the 403: they can already see
    // the contract, so refusing them by name reveals nothing.
    this.assertParty(contract, userId);

    if (contract.status !== ContractStatus.DRAFT) {
      throw new BadRequestException('Only a draft can be edited. Send a new version instead.');
    }
    if (contract.brandId !== userId) {
      throw new ForbiddenException('Only the party that drafted this contract can edit it');
    }
    if (data.totalAmount !== undefined && (!Number.isInteger(data.totalAmount) || data.totalAmount <= 0)) {
      throw new BadRequestException('Total must be a whole number of paise greater than zero');
    }
    // Editing the total has to respect the agreed price too, or the check on
    // create is one PUT away from meaning nothing.
    if (data.totalAmount !== undefined && contract.campaignId) {
      await this.assertMatchesAgreedPrice(
        contract.campaignId,
        contract.creatorId,
        BigInt(data.totalAmount),
      );
    }

    const updated = await this.prisma.contract.update({
      where: { id },
      data: {
        ...(data.title !== undefined && { title: data.title.trim() }),
        ...(data.content !== undefined && { content: data.content }),
        ...(data.terms !== undefined && { terms: data.terms }),
        ...(data.totalAmount !== undefined && { totalAmount: BigInt(data.totalAmount) }),
        ...(data.startDate !== undefined && { startDate: new Date(data.startDate) }),
        ...(data.endDate !== undefined && { endDate: new Date(data.endDate) }),
      },
    });

    await this.audit.record({
      userId,
      action: 'contract.updated',
      resourceType: 'contract',
      resourceId: id,
      changes: { before: { title: contract.title, totalAmount: contract.totalAmount.toString() },
                 after: { title: updated.title, totalAmount: updated.totalAmount.toString() } },
      ...ctx,
    });
    return updated;
  }

  /** Sends a draft out for acceptance. */
  async send(id: string, userId: string, expiresAt?: Date, ctx: ActorContext = {}) {
    const contract = await this.prisma.contract.findUnique({ where: { id } });
    if (!contract) throw new NotFoundException('Contract not found');
    this.assertParty(contract, userId);
    if (contract.brandId !== userId) {
      throw new ForbiddenException('Only the party that drafted this contract can send it');
    }
    this.assertTransition(contract.status, ContractStatus.PENDING_SIGNATURE);

    /**
     * Freeze what is being sent.
     *
     * Acceptance already records who and when; this records *what*. Editing is
     * refused after DRAFT, so the terms cannot change — but that rests on the
     * edit rules staying correct forever, and a hash makes a divergence
     * detectable rather than merely improbable.
     */
    const updated = await this.prisma.contract.update({
      where: { id },
      data: {
        status: ContractStatus.PENDING_SIGNATURE,
        termsHash: hashTerms(contract),
        ...(expiresAt && { expiresAt }),
      },
    });
    await this.audit.record({
      userId, action: 'contract.sent', resourceType: 'contract', resourceId: id, ...ctx,
    });

    /**
     * Tell the person who has to sign it.
     *
     * Sending moved the contract to PENDING_SIGNATURE, froze the terms and
     * scheduled its expiry, and told nobody. The only notification this flow
     * ever produced was `contract.expired` — so the creator's first word about
     * a contract was that it had run out, and a deal both sides wanted stalled
     * in silence until then.
     *
     * Keyed on the contract, so re-sending the same one does not arrive twice.
     */

    /**
     * Tell the person who has to sign it.
     *
     * Sending moved the contract to PENDING_SIGNATURE, froze the terms and
     * scheduled its expiry, and told nobody. The only notification this flow
     * ever produced was `contract.expired` — so the creator's first word about
     * a contract was that it had run out, and a deal both sides wanted stalled
     * in silence until then.
     *
     * Keyed on the contract, so re-sending the same one does not arrive twice.
     */
    await this.notifier.notify({
      userId: contract.creatorId,
      key: `contract.sent:${id}`,
      type: NotificationType.CONTRACT,
      title: 'A contract is waiting for your signature',
      body:
        `${contract.title} — ${rupees(contract.totalAmount)}. ` +
        'Open it to read the terms and accept.',
      data: { contractId: id, campaignId: contract.campaignId },
    });

    /**
     * An unsigned contract should not sit open forever.
     *
     * Only ever retires one still PENDING_SIGNATURE — the handler re-checks,
     * because a SIGNED or ACTIVE contract may have money held against it and
     * tearing that up on a timer is not a decision a scheduler gets to make.
     */
    if (expiresAt) {
      await this.tasks.schedule({
        kind: 'contract-expiry',
        idempotencyKey: key.contractExpiry(id),
        runAt: expiresAt,
        payload: { id },
      });
    }

    return updated;
  }

  /**
   * A party records that they accept the contract as written.
   *
   * Again: a record of acceptance, not a signature. It is written in the same
   * transaction as its audit row, so there is never a state change without a
   * record of who caused it.
   *
   * The contract moves to SIGNED only when both parties have accepted, which
   * is why this is not a plain status transition.
   */
  async accept(id: string, userId: string, ctx: ActorContext = {}) {
    const signed = await this.prisma.$transaction(async (tx) => {
      // Locked: two parties accepting at once would otherwise both read
      // "other side has not accepted" and neither would move it to SIGNED.
      await tx.$queryRaw`SELECT id FROM "Contract" WHERE id = ${id} FOR UPDATE`;

      const contract = await tx.contract.findUnique({ where: { id } });
      if (!contract) throw new NotFoundException('Contract not found');
      this.assertParty(contract, userId);

      /**
       * A contract past its deadline cannot be accepted.
       *
       * Checked here rather than by a scheduler: there is no job runner, and a
       * deadline that only takes effect when some background process happens
       * to run is a deadline that can be accepted past.
       */
      if (contract.expiresAt && contract.expiresAt <= new Date()) {
        throw new BadRequestException(
          'This contract has expired. Ask the brand to send a fresh one.',
        );
      }

      /**
       * The terms must be the terms that were sent.
       *
       * Editing is refused after DRAFT, so this should never fire — which is
       * exactly why it is worth having. If it ever does, something changed the
       * commercial terms of a contract somebody is about to be bound by, and
       * refusing is the only safe answer.
       */
      if (contract.termsHash && hashTerms(contract) !== contract.termsHash) {
        throw new BadRequestException(
          'These terms have changed since the contract was sent. Ask for a fresh one.',
        );
      }

      if (contract.status !== ContractStatus.PENDING_SIGNATURE) {
        throw new BadRequestException('This contract is not awaiting acceptance');
      }

      const isBrand = contract.brandId === userId;
      if (isBrand ? contract.brandSignedAt : contract.creatorSignedAt) {
        throw new BadRequestException('You have already accepted this contract');
      }

      const now = new Date();
      const otherAccepted = isBrand ? contract.creatorSignedAt : contract.brandSignedAt;

      const updated = await tx.contract.update({
        where: { id },
        data: {
          ...(isBrand
            ? { brandSignedAt: now, ipBrand: ctx.ipAddress ?? null }
            : { creatorSignedAt: now, ipCreator: ctx.ipAddress ?? null }),
          // Both sides in: the document is agreed.
          ...(otherAccepted && { status: ContractStatus.SIGNED }),
        },
      });

      await this.audit.recordIn(tx, {
        userId,
        action: 'contract.accepted',
        resourceType: 'contract',
        resourceId: id,
        metadata: { party: isBrand ? 'brand' : 'creator', bothAccepted: !!otherAccepted },
        ...ctx,
      });

      return {
        updated,
        other: isBrand ? contract.creatorId : contract.brandId,
        bothAccepted: !!otherAccepted,
        title: contract.title,
      };
    });

    /**
     * The other side is waiting to know.
     *
     * `contract.sent` announced itself; the acceptance did not, so a brand who
     * sent a contract had no way of learning it had been signed except by
     * opening it — and until it is signed by both they cannot fund.
     *
     * Outside the transaction, and the message says which of the two happened:
     * one signature is progress, two is a document that binds.
     */
    await this.notifier.notify({
      userId: signed.other,
      key: `contract.accepted:${id}:${signed.bothAccepted ? 'both' : 'one'}`,
      type: NotificationType.CONTRACT,
      title: signed.bothAccepted ? 'Your contract is signed' : 'Your contract was accepted',
      body: signed.bothAccepted
        ? `Both sides have now signed “${signed.title}”. The escrow can be funded.`
        : `“${signed.title}” was accepted. It binds once you have signed it too.`,
      data: { contractId: id },
    });

    return signed.updated;
  }

  /** Moves an agreed contract into effect, or through the rest of its life. */
  async transition(id: string, userId: string, to: ContractStatus, ctx: ActorContext = {}) {
    const contract = await this.prisma.contract.findUnique({ where: { id } });
    if (!contract) throw new NotFoundException('Contract not found');
    this.assertParty(contract, userId);
    this.assertTransition(contract.status, to);

    // SIGNED is reached by both parties accepting, never by asking for it.
    if (to === ContractStatus.SIGNED) {
      throw new BadRequestException('A contract becomes signed when both parties accept it');
    }

    /**
     * Only the brand may pull a sent contract back to DRAFT.
     *
     * The transition itself is legitimate — a brand who spots a mistake after
     * sending should be able to fix it. What was wrong is that *either* party
     * could do it, so a creator could recall the document sent to them, and
     * that any acceptance or view already recorded survived the round trip: the
     * brand could edit the terms and the row would still say the creator had
     * read and accepted them. `accept()` re-checks the terms hash, which
     * catches the edit-then-accept case, but not the record left behind.
     */
    const recalling = contract.status === ContractStatus.PENDING_SIGNATURE && to === ContractStatus.DRAFT;
    if (recalling && contract.brandId !== userId) {
      throw new ForbiddenException('Only the brand who sent this contract can pull it back');
    }

    /**
     * A signed contract is not one party's to tear up.
     *
     * Terminating does not touch escrow, which is correct — but it leaves a
     * TERMINATED contract standing beside money still held against the same
     * deal, and every reading of "what did we agree" then depends on which
     * record you look at. Refused while the money is live, in the same terms as
     * removing an accepted creator. A DRAFT or unpaid deal can still be
     * abandoned freely.
     */
    if (
      to === ContractStatus.TERMINATED &&
      (contract.status === ContractStatus.SIGNED || contract.status === ContractStatus.ACTIVE) &&
      contract.campaignId
    ) {
      const liveEscrow = await this.prisma.escrow.findFirst({
        where: {
          campaignId: contract.campaignId,
          creatorId: contract.creatorId,
          status: {
            in: [
              EscrowStatus.PENDING_PAYMENT,
              EscrowStatus.FUNDED,
              EscrowStatus.PARTIAL_RELEASE,
              EscrowStatus.DISPUTED,
            ],
          },
        },
        select: { id: true },
      });
      if (liveEscrow) {
        throw new BadRequestException(
          'Money is held in escrow against this contract — release or refund it before terminating',
        );
      }
    }

    /**
     * A contract that ends before it was ever signed is a different fact.
     *
     * Both states are TERMINATED — the document is over either way, and a
     * second status for it would be a migration to say what the dates already
     * say. But the *event* is not the same: "we ended our agreement" and "there
     * was never an agreement" read identically in a record that calls both
     * `contract.terminated`, and an arbitrator reading a dispute pack is
     * deciding partly on which one happened.
     *
     * `contract.declined` sat in the timeline registry with a label and nothing
     * could write it, so it was removed. This is what writes it.
     */
    const neverSigned =
      contract.status === ContractStatus.PENDING_SIGNATURE && to === ContractStatus.TERMINATED;
    const action = neverSigned ? 'contract.declined' : `contract.${to.toLowerCase()}`;

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.contract.update({
        where: { id },
        data: {
          status: to,
          ...(to === ContractStatus.ACTIVE && !contract.startDate && { startDate: new Date() }),
          // Recalling voids what was recorded against the version being pulled
          // back. Anything else would let an edited document keep someone
          // else's acceptance.
          ...(recalling && {
            brandSignature: null,
            creatorSignature: null,
            viewedByBrandAt: null,
            viewedByCreatorAt: null,
            termsHash: null,
          }),
        },
      });
      await this.audit.recordIn(tx, {
        userId,
        action,
        resourceType: 'contract',
        resourceId: id,
        changes: { before: { status: contract.status }, after: { status: to } },
        /*
         * Whether the person ending it had signed, because that is the
         * difference between refusing somebody else's document and taking back
         * your own. The record says which; it does not judge either.
         */
        ...(neverSigned && {
          metadata: {
            endedBy: contract.brandId === userId ? 'brand' : 'creator',
            hadSigned:
              contract.brandId === userId
                ? contract.brandSignedAt !== null
                : contract.creatorSignedAt !== null,
          },
        }),
        ...ctx,
      });
      return updated;
    });

    /*
     * The other side is waiting on a signature that is not coming.
     *
     * `contract.sent` announced itself and `contract.accepted` now does too;
     * the one outcome that leaves somebody waiting indefinitely said nothing.
     */
    if (neverSigned) {
      await this.notifier.notify({
        userId: contract.brandId === userId ? contract.creatorId : contract.brandId,
        key: `contract.declined:${id}`,
        type: NotificationType.CONTRACT,
        title: 'A contract was not signed',
        body: `“${contract.title}” has been ended before both sides signed it. Nothing is agreed and nothing is owed either way.`,
        data: { contractId: id },
      });
    }

    return result;
  }

  /** Everything that has happened to this contract. */
  async history(id: string, userId: string) {
    await this.findById(id, userId);
    return this.audit.history('contract', id);
  }

  /**
   * A contract is invisible to anyone who is not party to it — including the
   * fact that it exists.
   *
   * This is deliberately 404 rather than 403. A 403 answers the question "is
   * there a contract with this id", which is the question an outsider is
   * actually asking; against a competitor's id it also confirms who is
   * contracting with whom. Uploads already answer this way for files that
   * belong to someone else, so this is the convention here, not a special
   * case. The message matches the genuine not-found message exactly, because
   * distinct wording leaks what distinct status codes would have.
   */
  /** The campaign a contract is attached to has to be the brand's own. */
  private async assertOwnCampaign(campaignId: string, brandId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { brandId: true },
    });
    // Same convention as everywhere else: a campaign you have no part in is
    // reported as absent rather than forbidden.
    if (!campaign || campaign.brandId !== brandId) {
      throw new NotFoundException('Campaign not found');
    }
  }

  /**
   * The contract has to say the same number the two sides agreed on.
   *
   * The audit's point was that a contract's `totalAmount`, an escrow's
   * `amount` and a milestone's `amount` were three unrelated values. The
   * escrow already funds from the accepted offer; this closes the last of the
   * three, so a signed contract cannot quietly state a different price from
   * the one the creator accepted.
   *
   * Only binds when an offer was actually accepted — a deal with no
   * negotiation has nothing to contradict.
   */
  private async assertMatchesAgreedPrice(campaignId: string, creatorId: string, total: bigint) {
    const application = await this.prisma.campaignApplication.findFirst({
      where: { campaignId, creatorId },
      select: { agreedAmount: true },
    });
    if (application?.agreedAmount != null && application.agreedAmount !== total) {
      throw new BadRequestException(
        `The agreed price for this creator is ${fromMinor(application.agreedAmount)} — the contract has to say the same`,
      );
    }
  }

  private assertParty(contract: { brandId: string; creatorId: string }, userId: string) {
    if (contract.brandId !== userId && contract.creatorId !== userId) {
      throw new NotFoundException('Contract not found');
    }
  }

  private assertTransition(from: ContractStatus, to: ContractStatus) {
    if (!canTransition(from, to)) {
      throw new BadRequestException(`A ${from} contract cannot become ${to}`);
    }
  }
}
