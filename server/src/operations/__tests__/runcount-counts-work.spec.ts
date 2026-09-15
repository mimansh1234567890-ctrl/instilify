import { AutomationsService } from '../automations.service';

/**
 * A rule that did nothing must not report having run.
 *
 * `tag_contact` and `set_contact_stage` both begin `if (!context.contactId)
 * return`, and not one of the five producers of an automation event ever set
 * `contactId` — so both actions were unreachable. `fire` incremented `runCount`
 * and stamped `lastRunAt` anyway, because it counted rules it had reached
 * rather than work it had done. The screen told its owner the rule had fired
 * fourteen times while it had never once tagged anything.
 *
 * A counter that counts attempts is worse than no counter, because it is read
 * as evidence that the feature works.
 *
 * The producers now pass the counterparty and `DealNotifier` resolves the CRM
 * contact from it, so the actions can reach a contact — and when there is no
 * contact to reach, nothing is claimed.
 */

const USER = 'brand-1';

function svc(over: { contact?: any; stageMoved?: number; rules?: any[] } = {}) {
  const notifications = { create: jest.fn().mockResolvedValue(undefined) };
  const prisma: any = {
    crmContact: {
      findFirst: jest.fn().mockResolvedValue(
        over.contact === undefined ? { id: 'ct-1', tags: [] } : over.contact,
      ),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: over.stageMoved ?? 1 }),
    },
    automation: {
      findMany: jest.fn().mockResolvedValue(over.rules ?? []),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  return { s: new AutomationsService(prisma, notifications as never), prisma, notifications };
}

const rule = (actions: unknown[]) => [{ id: 'a1', name: 'A rule', actions }];

const TAG = { type: 'tag_contact', config: { tag: 'vip' } };
const STAGE = { type: 'set_contact_stage', config: { stage: 'won' } };
const NOTIFY = { type: 'notify', config: { message: 'Something happened' } };

describe('runCount', () => {
  it('DOES NOT MOVE when the event carried no contact for a CRM rule to act on', async () => {
    const { s, prisma } = svc({ rules: rule([TAG]) });

    await expect(s.fire('offer.accepted', { userId: USER })).resolves.toBe(0);
    expect(prisma.automation.update).not.toHaveBeenCalled();
  });

  it('moves when the contact is there and the tag is added', async () => {
    const { s, prisma } = svc({ rules: rule([TAG]) });

    await expect(s.fire('offer.accepted', { userId: USER, contactId: 'ct-1' })).resolves.toBe(1);
    expect(prisma.automation.update.mock.calls[0][0].data).toMatchObject({
      runCount: { increment: 1 },
    });
  });

  it('does not move when the contact already carries the tag — no failure, but no work', async () => {
    const { s, prisma } = svc({ rules: rule([TAG]), contact: { id: 'ct-1', tags: ['vip'] } });

    await expect(s.fire('offer.accepted', { userId: USER, contactId: 'ct-1' })).resolves.toBe(0);
    expect(prisma.crmContact.update).not.toHaveBeenCalled();
    expect(prisma.automation.update).not.toHaveBeenCalled();
  });

  it('does not move when the named contact belongs to somebody else', async () => {
    // `updateMany` matching nothing is exactly the cross-account case the
    // `ownerId` in the where clause is there to refuse.
    const { s, prisma } = svc({ rules: rule([STAGE]), stageMoved: 0 });

    await expect(
      s.fire('offer.accepted', { userId: USER, contactId: 'someone-elses' }),
    ).resolves.toBe(0);
    expect(prisma.automation.update).not.toHaveBeenCalled();
  });

  it('moves for a notify rule, which always does something', async () => {
    const { s, notifications } = svc({ rules: rule([NOTIFY]) });

    await expect(s.fire('offer.accepted', { userId: USER })).resolves.toBe(1);
    expect(notifications.create).toHaveBeenCalled();
  });

  it('moves once for a rule whose actions only partly applied', async () => {
    // One notification sent and one tag skipped is still a rule that ran.
    const { s, prisma } = svc({ rules: rule([NOTIFY, TAG]) });

    await expect(s.fire('offer.accepted', { userId: USER })).resolves.toBe(1);
    expect(prisma.automation.update).toHaveBeenCalledTimes(1);
  });

  it('does not stamp lastRunAt on a rule that did nothing', async () => {
    const { s, prisma } = svc({ rules: rule([TAG, STAGE]) });

    await s.fire('offer.accepted', { userId: USER });
    expect(prisma.automation.update).not.toHaveBeenCalled();
  });
});
