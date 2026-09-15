import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationType } from '@prisma/client';

import { EmailService } from '../auth/email.service';
import { absoluteDealLink } from './deal-link';
import { PrismaService } from '../common/prisma.service';
import { AutomationsService } from '../operations/automations.service';
import { NotificationsService } from './notifications.service';

/**
 * Tells the other side that something happened.
 *
 * Every deal transition already writes an audit row; almost none of them told
 * the person waiting on it. A creator learned their work had been approved by
 * opening the app and looking, which is the same as not being told.
 *
 * Two rules keep this from becoming noise:
 *
 * **Deduplicated.** The same event on the same resource does not notify twice
 * within a window, so a brand tapping approve twice, or a retried request,
 * produces one notification. The check is a query rather than a cache because
 * there is no shared cache between instances, and a per-process one would
 * simply stop working the moment there are two.
 *
 * **Never fatal.** A notification failing must not roll back the thing it was
 * announcing. Approving a milestone that fails because a push token expired
 * would be a far worse bug than a missed notification, so every send is
 * caught and logged.
 */

type DealEvent = {
  /** Who is being told. */
  userId: string;
  /** Groups the dedup window — usually the resource the event happened to. */
  key: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /**
   * Send an email too. On by default, because the point of a deal event is
   * reaching someone who is not currently looking at the app. Set false for
   * anything that only makes sense in context.
   */
  email?: boolean;
  /** Optional deep link for the email's button. */
  actionUrl?: string;
  actionLabel?: string;
  /**
   * The automation trigger this event is, if it is one.
   *
   * Automations were fully creatable through their API and **nothing ever ran
   * one** — every declared trigger is an event that already passes through
   * here, so this is the single place they are fired from. A domain service
   * does not have to know the feature exists; it adds one field to a call it
   * was already making.
   */
  automation?: {
    trigger: string;
    ownerId: string;
    contactId?: string;
    /**
     * The other side of the deal, so the CRM actions can find who to act on.
     *
     * `tag_contact` and `set_contact_stage` both begin `if (!context.contactId)
     * return`, and not one of the five producers ever set it — so both actions
     * were unreachable while the rules that used them still reported having
     * run. Resolving the contact is done once below rather than in each
     * producer, which knows the counterparty's user id and nothing about CRM.
     */
    counterpartyId?: string;
  };
};

/** Two of the same event inside this window is a duplicate, not two events. */
const DEDUP_WINDOW_MS = 60_000;

@Injectable()
export class DealNotifier {
  private readonly log = new Logger(DealNotifier.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    @Inject(forwardRef(() => AutomationsService))
    private automations: AutomationsService,
    private email: EmailService,
    private config: ConfigService,
  ) {}

  async notify(event: DealEvent): Promise<void> {
    /**
     * Fired before the dedup check, and outside the try.
     *
     * Before, because a repeated notification is a duplicate *message* — the
     * underlying event still happened, and a rule that should tag a contact
     * must not be skipped because somebody was told about it a minute ago.
     *
     * `fire` never throws by its own contract, so this cannot fail a deal.
     */
    if (event.automation) {
      await this.automations.fire(event.automation.trigger, {
        userId: event.automation.ownerId,
        contactId:
          event.automation.contactId ??
          (await this.contactFor(event.automation.ownerId, event.automation.counterpartyId)),
        subject: event.key,
      });
    }

    try {
      const since = new Date(Date.now() - DEDUP_WINDOW_MS);
      const duplicate = await this.prisma.notification.findFirst({
        where: {
          userId: event.userId,
          type: event.type,
          createdAt: { gte: since },
          // `data.key` identifies the event; the title alone would collapse two
          // genuinely different milestones into one.
          data: { path: ['key'], equals: event.key },
        },
        select: { id: true },
      });
      if (duplicate) return;

      const notification = await this.notifications.create(
        event.userId,
        event.type,
        event.title,
        event.body,
        { ...event.data, key: event.key },
      );

      /**
       * And an email, because in-app only reaches people already looking.
       *
       * A marketplace nobody opens daily cannot rely on a badge nobody sees.
       * Sent after the in-app record so a mail failure cannot cost the
       * notification, and inside the same dedup so a retry does not send twice.
       */
      if (event.email !== false) {
        const recipient = await this.prisma.user.findUnique({
          where: { id: event.userId },
          select: { email: true, name: true },
        });
        if (recipient?.email) {
          /**
           * The button, derived rather than passed.
           *
           * `EmailService` renders its call-to-action only `if (actionUrl)`,
           * and across offers, webhooks, cancellations and contracts not one
           * `notify({...})` call site set one — so every deal email went out
           * saying what happened and giving the reader nowhere to go.
           *
           * Adding it at each of those dozen call sites would leave the
           * thirteenth without a link and nobody would notice, which is how
           * this happened. The ids are already on the notification because
           * the in-app routing needs them, so the link comes from the same
           * data. An event that carries none gets no button, which is the
           * honest rendering of an announcement.
           */
          const link = absoluteDealLink(
            { ...event.data, key: event.key },
            this.config.get<string>('APP_LINK_BASE'),
          );

          await this.email.sendDealEvent(recipient.email, {
            name: recipient.name,
            title: event.title,
            body: event.body,
            actionUrl: event.actionUrl ?? link?.path,
            actionLabel: event.actionLabel ?? link?.label,
          });
          /**
           * Recorded only after the send returned.
           *
           * `sentEmail` was a column nothing wrote, so it read `false` on
           * every notification ever created and "was this emailed?" had no
           * answer — which is the first question asked when somebody says
           * they were never told about a release. Written here rather than
           * beside `create`, because that is the only line that knows an
           * email actually went; `sendDealEvent` throws on a refused send and
           * the catch below has always swallowed it.
           */
          await this.prisma.notification.update({
            where: { id: notification.id },
            data: { sentEmail: true },
          });
        }
      }
    } catch (err) {
      // Deliberately swallowed. See the note above: the deal matters more than
      // the announcement of it.
      this.log.warn(`Notification for ${event.key} failed: ${(err as Error).message}`);
    }
  }

  /** The other party to a campaign, which is who almost every event is for. */
  async counterpartyOf(campaignId: string, actorId: string): Promise<string | null> {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { brandId: true },
    });
    if (!campaign) return null;
    if (campaign.brandId !== actorId) return campaign.brandId;

    // The brand acted, so the creator is told — the one on the deal, not every
    // applicant.
    const accepted = await this.prisma.campaignApplication.findFirst({
      where: { campaignId, status: { in: ['ACCEPTED', 'NEGOTIATING'] } },
      select: { creatorId: true },
    });
    return accepted?.creatorId ?? null;
  }

  /**
   * The owner's CRM contact for the person on the other side, if they have one.
   *
   * `CrmContact` carries `linkedUserId` with a unique on `(ownerId,
   * linkedUserId)`, which is how saved creators are stored — so a brand that
   * has saved a creator already has the row these actions need. Nobody who has
   * not saved them gets one, and `undefined` is the right answer then: the
   * rule simply does not tag anything.
   *
   * Never throws. This sits in front of a notification, and a CRM lookup is not
   * a reason a deal event fails to reach somebody.
   */
  private async contactFor(ownerId: string, counterpartyId?: string) {
    if (!counterpartyId) return undefined;
    try {
      const contact = await this.prisma.crmContact.findUnique({
        where: { ownerId_linkedUserId: { ownerId, linkedUserId: counterpartyId } },
        select: { id: true, deletedAt: true },
      });
      return contact && !contact.deletedAt ? contact.id : undefined;
    } catch (err) {
      this.log.warn(`Could not resolve a CRM contact for an automation: ${(err as Error).message}`);
      return undefined;
    }
  }
}
