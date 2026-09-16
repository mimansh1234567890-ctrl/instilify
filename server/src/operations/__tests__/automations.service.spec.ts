import { BadRequestException, NotFoundException } from '@nestjs/common';

/// <reference types="node" />
import { execSync } from 'child_process';

import { ACTIONS, AutomationsService, TRIGGERS, validateActions } from '../automations.service';

/**
 * An automation runs while its owner is asleep, with nothing to press cancel.
 * Almost every test here is about the boundary on what it may do.
 */

const USER = 'brand-1';
const OTHER = 'brand-2';

function svc(over: Record<string, any> = {}) {
  const notifications = { create: jest.fn().mockResolvedValue(undefined) };
  const prisma: any = {
    crmContact: {
      findFirst: jest.fn().mockResolvedValue({ id: 'ct-1', tags: [] }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    ...over,
    automation: {
      findUnique: jest.fn().mockResolvedValue({ id: 'a1', userId: USER }),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: 'a-new', ...data })),
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
      ...over.automation,
    },
  };
  return { s: new AutomationsService(prisma, notifications as any), prisma, notifications };
}

describe('every declared trigger actually fires', () => {
  /*
    Eight were declared and five had no event behind them, so a person could
    build a rule on `contract.signed`, enable it, and watch runCount stay at
    zero for ever. A trigger nobody emits is a promise the product does not
    keep — the same defect as a screen calling a route that does not exist.

    Read from the source rather than a hand-kept list, because a hand-kept list
    is what drifted in the first place.
  */
  const emitted = new Set(
    execSync(
      `grep -rhoE "trigger: '[a-z.]+'" ${__dirname}/../../ --include='*.service.ts' || true`,
      { encoding: 'utf8' },
    )
      .split('\n')
      .map((l) => l.replace(/.*'([a-z.]+)'.*/, '$1'))
      .filter(Boolean),
  );

  it.each([...TRIGGERS])('%s is emitted by a domain service', (trigger) => {
    expect([...emitted]).toContain(trigger);
  });
});

describe('what an automation may never do', () => {
  it.each([
    'release_escrow',
    'pay_creator',
    'issue_refund',
    'accept_offer',
    'reject_offer',
    'grant_role',
    'send_email',
  ])('refuses the action %s', (type) => {
    // A rule that releases an escrow when a milestone is approved sounds
    // reasonable right up until a brand wakes to find it paid for work nobody
    // looked at. Approval IS the protection this product sells.
    expect(() => validateActions([{ type }])).toThrow(BadRequestException);
  });

  it('has no money, offer or permission verb in its registry at all', () => {
    const all = ACTIONS.join(' ');
    expect(all).not.toMatch(/release|pay|payout|refund|offer|role|permission|grant|email/i);
  });

  it('gives notify no recipient field to point elsewhere', () => {
    const [action] = validateActions([
      { type: 'notify', config: { message: 'hi', to: 'someone@else.com' } },
    ]);
    // The config is rebuilt, not passed through, so an extra key cannot smuggle
    // a recipient in.
    expect(action.config).toEqual({ message: 'hi' });
  });
});

describe('validation happens on write', () => {
  it('requires at least one action', () => {
    // A rule that fails at 3am fails silently.
    expect(() => validateActions([])).toThrow(/at least one action/);
  });

  it('caps how many things one rule may do', () => {
    const five = Array(6).fill({ type: 'notify', config: { message: 'x' } });
    expect(() => validateActions(five)).toThrow(/at most 5/);
  });

  it('requires a notify action to say something', () => {
    expect(() => validateActions([{ type: 'notify', config: {} }])).toThrow(/needs a message/);
  });

  it('refuses an unknown trigger', async () => {
    const { s } = svc();
    await expect(
      s.create(USER, { name: 'x', triggerType: 'money.appeared', actions: [{ type: 'notify', config: { message: 'y' } }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('whose automation it is', () => {
  it('refuses another account’s as if it did not exist', async () => {
    const { s } = svc({ automation: { findUnique: jest.fn().mockResolvedValue({ id: 'a1', userId: OTHER }) } });
    await expect(s.get(USER, 'a1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('only loads rules belonging to the account the event happened to', async () => {
    const { s, prisma } = svc();
    await s.fire('offer.accepted', { userId: USER });
    expect(prisma.automation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { triggerType: 'offer.accepted', enabled: true, userId: USER } }),
    );
  });
});

describe('firing', () => {
  const rule = { id: 'a1', name: 'Tag applicants', actions: [{ type: 'notify', config: { message: 'Someone applied' } }] };

  it('notifies the owner, never an address', async () => {
    const { s, notifications } = svc({ automation: { findMany: jest.fn().mockResolvedValue([rule]) } });
    await s.fire('milestone.submitted', { userId: USER });
    expect(notifications.create).toHaveBeenCalledWith(
      USER, 'SYSTEM', 'Automation', 'Someone applied', expect.anything(),
    );
  });

  it('counts a run', async () => {
    const { s, prisma } = svc({ automation: { findMany: jest.fn().mockResolvedValue([rule]) } });
    await s.fire('milestone.submitted', { userId: USER });
    expect(prisma.automation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { runCount: { increment: 1 }, lastRunAt: expect.any(Date) } }),
    );
  });

  it('NEVER throws, so a broken rule cannot fail the thing that triggered it', async () => {
    const { s } = svc({
      automation: {
        findMany: jest.fn().mockResolvedValue([rule]),
        update: jest.fn().mockRejectedValue(new Error('db down')),
      },
    });
    // A creator's submission must not fail because a brand's automation is bad.
    await expect(s.fire('milestone.submitted', { userId: USER })).resolves.toBe(0);
  });

  it('survives the rules themselves being unreadable', async () => {
    const { s } = svc({
      automation: { findMany: jest.fn().mockRejectedValue(new Error('db down')) },
    });
    await expect(s.fire('milestone.submitted', { userId: USER })).resolves.toBe(0);
  });

  it('ignores an event nothing may listen for', async () => {
    const { s, prisma } = svc();
    // `escrow.released` is not in TRIGGERS — releasing money is not something
    // a rule may hang off, deliberately.
    await expect(s.fire('escrow.released', { userId: USER })).resolves.toBe(0);
    expect(prisma.automation.findMany).not.toHaveBeenCalled();
  });

  it('will not tag a contact belonging to somebody else', async () => {
    const { s, prisma } = svc({
      automation: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'a1', name: 'tag', actions: [{ type: 'tag_contact', config: { tag: 'vip' } }] },
        ]),
      },
      crmContact: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() },
    });
    await s.fire('offer.accepted', { userId: USER, contactId: 'someone-elses' });
    expect(prisma.crmContact.update).not.toHaveBeenCalled();
  });

  it('does not add a tag a contact already has', async () => {
    const { s, prisma } = svc({
      automation: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'a1', name: 'tag', actions: [{ type: 'tag_contact', config: { tag: 'vip' } }] },
        ]),
      },
      crmContact: {
        findFirst: jest.fn().mockResolvedValue({ id: 'ct-1', tags: ['vip'] }),
        update: jest.fn(),
      },
    });
    await s.fire('offer.accepted', { userId: USER, contactId: 'ct-1' });
    expect(prisma.crmContact.update).not.toHaveBeenCalled();
  });
});

/**
 * `String()` accepts everything, and that is the whole defect.
 *
 * An object sent as a message became the literal "[object Object]": fifteen
 * non-empty characters, so it passed the "a notify action needs a message"
 * check, passed the 280-character check, and was stored as a real automation.
 * It then told its owner "[object Object]" on every run, or wrote that text
 * onto a CRM contact's stage where it looked like something somebody chose.
 */
describe('a field that is not text is a field that was not sent', () => {
  it.each([
    ['an object', { nested: true }],
    ['an array', ['a']],
    ['a number', 7],
    ['a boolean', true],
  ])('refuses a notify message that is %s', (_label, message) => {
    expect(() => validateActions([{ type: 'notify', config: { message } }])).toThrow(
      BadRequestException,
    );
  });

  it('refuses a tag and a stage that are not text', () => {
    expect(() => validateActions([{ type: 'tag_contact', config: { tag: {} } }])).toThrow(
      BadRequestException,
    );
    expect(() => validateActions([{ type: 'move_stage', config: { stage: {} } }])).toThrow(
      BadRequestException,
    );
  });

  it('still takes a real message', () => {
    expect(validateActions([{ type: 'notify', config: { message: ' ship it ' } }])).toEqual([
      { type: 'notify', config: { message: 'ship it' } },
    ]);
  });

  it('a stored action whose field is not text writes nothing at all', async () => {
    // Rows written before the guard existed can still hold anything, so the
    // run path refuses them too rather than writing the coerced string.
    const { s, prisma, notifications } = svc();
    const automation = {
      id: 'a1',
      userId: USER,
      active: true,
      trigger: TRIGGERS[0],
      actions: [
        { type: 'tag_contact', config: { tag: { nope: 1 } } },
        { type: 'move_stage', config: { stage: ['nope'] } },
      ],
    };
    prisma.automation.findMany.mockResolvedValue([automation]);

    await s.fire(TRIGGERS[0] as never, { userId: USER, contactId: 'ct-1' });

    // Proves the action was reached and then refused, rather than the rule
    // never running: `tag_contact` looks the contact up before it reads the tag.
    expect(prisma.crmContact.findFirst).toHaveBeenCalled();
    expect(prisma.crmContact.update).not.toHaveBeenCalled();
    expect(prisma.crmContact.updateMany).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });
});
