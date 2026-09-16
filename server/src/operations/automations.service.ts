import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { NotificationType } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * "When this happens, do that."
 *
 * `Automation` has been in the schema since the operations module landed and
 * **nothing has ever written a row** — the trigger and action columns are free
 * JSON with no engine behind them.
 *
 * ── The boundary this feature lives or dies on ─────────────────────────
 *
 * An automation runs **while its owner is asleep**, with no one reading the
 * screen and nothing to press cancel. So the question is not "what would be
 * useful" but "what is safe to happen unattended", and the answer is a short
 * list.
 *
 * **What an action may do:** tell somebody something, and organise the owner's
 * own CRM. Notify. Tag a contact. Move a contact's stage.
 *
 * **What an action may NEVER do — enforced by the registry below, not by
 * convention:**
 *
 *   - **Move money.** No release, no payout, no refund. A rule that releases an
 *     escrow when a milestone is approved sounds reasonable right up until a
 *     brand wakes to find it paid for work it had not looked at. Approval IS
 *     the protection this product sells; automating it sells nothing.
 *   - **Accept or reject an offer.** That is the moment a price becomes
 *     binding, and it belongs to a person.
 *   - **Change who may do what.** No role, no permission, no agency grant.
 *   - **Email an arbitrary address.** An action that takes a recipient is a way
 *     to make the platform send mail to anyone. Notifications go to the
 *     automation's owner.
 *
 * If those ever need to widen, it is a product decision with a blast radius —
 * not a new string in a JSON column.
 */

/**
 * Events an automation may listen for. A closed set, like the task registry —
 * and **only the ones that actually fire.**
 *
 * This listed eight. Five of them had no event behind them at all, so a person
 * could build a rule on `application.received` or `contract.signed`, enable it,
 * and watch `runCount` stay at zero for ever. A trigger nobody emits is a
 * promise the product does not keep, which is the same class of defect as a
 * screen calling a route that does not exist.
 *
 * Each of these is emitted from a `DealNotifier.notify` call in the domain
 * service that owns the event — grep `trigger: '` to see every one. Adding the
 * missing five back is one field on the notify call that already announces
 * them, and they belong here the day that field exists, not before.
 */
export const TRIGGERS = [
  'offer.accepted',
  'milestone.submitted',
  'milestone.approved',
  'escrow.funded',
  'dispute.opened',
] as const;
export type Trigger = (typeof TRIGGERS)[number];

/** What may happen. Deliberately short — see the note above. */
export const ACTIONS = ['notify', 'tag_contact', 'set_contact_stage'] as const;
export type ActionType = (typeof ACTIONS)[number];

export type Action = { type: string; config?: Record<string, unknown> };

export type AutomationDraft = {
  name: string;
  description?: string;
  triggerType: string;
  triggerConfig?: Record<string, unknown>;
  actions?: Action[];
  enabled?: boolean;
};

/** One rule may do a few things, not a hundred. */
const MAX_ACTIONS = 5;

/**
 * A field the caller sent, as text, or nothing at all.
 *
 * `String()` accepts everything. An object arrived as the literal
 * "[object Object]" — fifteen non-empty characters, which satisfies every
 * check below: a valid message, a valid tag, a valid stage. The automation
 * then notified its owner with that text, or wrote it onto a CRM contact,
 * where it sat in the pipeline looking like a stage somebody had chosen.
 *
 * A field that is not text is a field that was not sent.
 */
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function isTrigger(v: string): v is Trigger {
  return (TRIGGERS as readonly string[]).includes(v);
}

export function isAction(v: string): v is ActionType {
  return (ACTIONS as readonly string[]).includes(v);
}

/**
 * Checks a rule before it is stored.
 *
 * Validating on write rather than on run is the point: a rule that fails at
 * 3am fails silently, and the person who wrote it finds out days later by
 * noticing nothing happened.
 */
export function validateActions(actions: unknown): Action[] {
  if (!Array.isArray(actions) || actions.length === 0) {
    throw new BadRequestException('An automation needs at least one action');
  }
  if (actions.length > MAX_ACTIONS) {
    throw new BadRequestException(`An automation may have at most ${MAX_ACTIONS} actions`);
  }

  return actions.map((raw) => {
    const a = raw as Action;
    if (!a || typeof a.type !== 'string' || !isAction(a.type)) {
      throw new BadRequestException(
        `Not something an automation may do: ${String((raw as Action)?.type)}`,
      );
    }
    if (a.type === 'notify') {
      const message = text(a.config?.message);
      if (!message) throw new BadRequestException('A notify action needs a message');
      if (message.length > 280) throw new BadRequestException('That message is too long');
      // No recipient field, deliberately: notifications go to the owner.
      return { type: a.type, config: { message } };
    }
    if (a.type === 'tag_contact') {
      const tag = text(a.config?.tag);
      if (!tag) throw new BadRequestException('A tag action needs a tag');
      return { type: a.type, config: { tag } };
    }
    const stage = text(a.config?.stage);
    if (!stage) throw new BadRequestException('A stage action needs a stage');
    return { type: a.type, config: { stage } };
  });
}

@Injectable()
export class AutomationsService {
  private readonly log = new Logger(AutomationsService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  async list(userId: string) {
    return this.prisma.automation.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async get(userId: string, id: string) {
    const row = await this.prisma.automation.findUnique({ where: { id } });
    if (!row || row.userId !== userId) throw new NotFoundException('No such automation');
    return row;
  }

  async create(userId: string, draft: AutomationDraft) {
    if (!draft?.name?.trim()) throw new BadRequestException('An automation needs a name');
    if (!isTrigger(draft.triggerType)) {
      throw new BadRequestException(`Not something to trigger on: ${draft.triggerType}`);
    }
    const actions = validateActions(draft.actions);

    return this.prisma.automation.create({
      data: {
        userId,
        name: draft.name.trim(),
        description: draft.description?.trim() ?? '',
        triggerType: draft.triggerType,
        triggerConfig: (draft.triggerConfig ?? {}) as any,
        actions: actions as any,
        enabled: draft.enabled ?? true,
      },
    });
  }

  async update(userId: string, id: string, draft: Partial<AutomationDraft>) {
    await this.get(userId, id);
    if (draft.triggerType !== undefined && !isTrigger(draft.triggerType)) {
      throw new BadRequestException(`Not something to trigger on: ${draft.triggerType}`);
    }
    return this.prisma.automation.update({
      where: { id },
      data: {
        ...(draft.name !== undefined && { name: draft.name.trim() }),
        ...(draft.description !== undefined && { description: draft.description.trim() }),
        ...(draft.triggerType !== undefined && { triggerType: draft.triggerType }),
        ...(draft.triggerConfig !== undefined && { triggerConfig: draft.triggerConfig as any }),
        ...(draft.actions !== undefined && { actions: validateActions(draft.actions) as any }),
        ...(draft.enabled !== undefined && { enabled: draft.enabled }),
      },
    });
  }

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await this.prisma.automation.delete({ where: { id } });
    return { deleted: true };
  }

  /**
   * Something happened. Run whatever was listening for it.
   *
   * **Never throws.** This is called from inside domain flows — an application
   * arriving, a milestone being approved — and a broken automation must not
   * fail the thing that triggered it. A rule that cannot run is a rule that did
   * not run; it is not a reason a creator's submission fails.
   */
  async fire(trigger: string, context: { userId: string; contactId?: string; subject?: string }) {
    if (!isTrigger(trigger)) return 0;

    let rules: { id: string; actions: unknown; name: string }[] = [];
    try {
      rules = await this.prisma.automation.findMany({
        where: { triggerType: trigger, enabled: true, userId: context.userId },
        select: { id: true, actions: true, name: true },
      });
    } catch (err) {
      this.log.warn(`Could not load automations for ${trigger}: ${(err as Error).message}`);
      return 0;
    }

    let ran = 0;
    for (const rule of rules) {
      try {
        /**
         * Counted only if something actually happened.
         *
         * `runCount` used to increment whenever a rule was reached, and both
         * CRM actions begin `if (!context.contactId) return`. So a rule that
         * tagged nothing, on an event that carried no contact, reported having
         * run — and the screen told its owner it had fired fourteen times while
         * it had never once done anything. A counter that counts attempts is
         * worse than no counter, because it is read as evidence.
         */
        let acted = false;
        for (const action of (rule.actions as Action[]) ?? []) {
          acted = (await this.perform(action, context)) || acted;
        }
        if (!acted) continue;

        await this.prisma.automation.update({
          where: { id: rule.id },
          data: { runCount: { increment: 1 }, lastRunAt: new Date() },
        });
        ran++;
      } catch (err) {
        this.log.warn(`Automation ${rule.id} failed: ${(err as Error).message}`);
      }
    }
    return ran;
  }

  /**
   * One action.
   *
   * The switch is exhaustive over `ACTIONS` and has no default that "tries
   * something" — an action type that reached here without being in the registry
   * is a bug, and doing nothing is the safe answer to it.
   */
  private async perform(
    action: Action,
    context: { userId: string; contactId?: string; subject?: string },
  ): Promise<boolean> {
    if (!isAction(action.type)) return false;

    if (action.type === 'notify') {
      await this.notifications.create(
        // The owner. There is no recipient field to point elsewhere.
        context.userId,
        NotificationType.SYSTEM,
        'Automation',
        text(action.config?.message),
        { subject: context.subject ?? null },
      );
      return true;
    }

    // Both remaining actions touch one CRM contact, and only one the caller
    // named. Nothing here looks a contact up by anything but its id, so a rule
    // cannot reach across accounts.
    if (!context.contactId) return false;

    if (action.type === 'tag_contact') {
      const contact = await this.prisma.crmContact.findFirst({
        where: { id: context.contactId, ownerId: context.userId },
        select: { id: true, tags: true },
      });
      if (!contact) return false;
      const tag = text(action.config?.tag);
      // A stored action whose field is not text does nothing, rather than
      // writing the word "[object Object]" onto somebody's contact.
      if (!tag) return false;
      // Already tagged is not a failure, but it is not work either.
      if (contact.tags.includes(tag)) return false;
      await this.prisma.crmContact.update({
        where: { id: contact.id },
        data: { tags: { set: [...contact.tags, tag] } },
      });
      return true;
    }

    const stage = text(action.config?.stage);
    if (!stage) return false;
    const moved = await this.prisma.crmContact.updateMany({
      where: { id: context.contactId, ownerId: context.userId },
      data: { stage },
    });
    // Zero means the contact is not this owner's, which is the cross-account
    // case the `where` is there to refuse.
    return moved.count > 0;
  }
}
