import { ChatService } from '../chat.service';

/**
 * Two threads between the same two people is worse than none.
 *
 * `getOrCreateConversation` read for an existing conversation and then created
 * one — two statements. Two people opening each other at the same moment, or
 * one screen mounting twice, both found nothing and both created. From then on
 * the history split: each side wrote into their own thread and read a silence
 * from the other.
 *
 * Proven against a real Postgres while this was written: two concurrent opens
 * with the arguments in opposite orders produced two conversations, and one
 * produced one. The pair lives in a join table, so there is no column to make
 * unique without a derived key and a migration — hence the advisory lock.
 */

const A = 'user-a';
const B = 'user-b';

function svc(foundInsideLock: unknown = null) {
  const calls: string[] = [];
  const tx = {
    $executeRaw: jest.fn((...args: unknown[]) => {
      calls.push('lock');
      return Promise.resolve(1);
    }),
    conversation: {
      findFirst: jest.fn(() => {
        calls.push('recheck');
        return Promise.resolve(foundInsideLock);
      }),
      create: jest.fn(() => {
        calls.push('create');
        return Promise.resolve({ id: 'convo-new', members: [] });
      }),
    },
  };
  const prisma: any = {
    // Nothing on the first read — this is the caller who will race.
    conversation: { findFirst: jest.fn().mockResolvedValue(null) },
    userBlock: { findFirst: jest.fn().mockResolvedValue(null) },
    privacyPreference: { findUnique: jest.fn().mockResolvedValue(null) },
    user: { findUnique: jest.fn().mockResolvedValue({ id: B, role: 'CREATOR', deletedAt: null }) },
    $transaction: jest.fn((fn: any) => fn(tx)),
  };
  const safety = { blockExistsBetween: jest.fn().mockResolvedValue(false) };
  return { s: new ChatService(prisma, safety as never), prisma, tx, calls, safety };
}

describe('opening a conversation', () => {
  it('locks the pair, re-reads under it, and only then creates', async () => {
    const { s, prisma, calls } = svc(null);

    await s.getOrCreateConversation(A, B);

    // A lock taken after the read it protects would protect nothing.
    expect(calls).toEqual(['lock', 'recheck', 'create']);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('returns the thread the other caller created instead of making a second', async () => {
    const theirs = { id: 'convo-theirs', members: [] };
    const { s, tx } = svc(theirs);

    await expect(s.getOrCreateConversation(A, B)).resolves.toBe(theirs);
    expect(tx.conversation.create).not.toHaveBeenCalled();
  });

  it('keys the lock on the pair sorted, so either direction queues behind the same one', async () => {
    const forward = svc(null);
    await forward.s.getOrCreateConversation(A, B);
    const reverse = svc(null);
    await reverse.s.getOrCreateConversation(B, A);

    const keyOf = (t: any) => t.$executeRaw.mock.calls[0].slice(1);
    expect(keyOf(forward.tx)).toEqual(keyOf(reverse.tx));
    expect(keyOf(forward.tx)).toContain(`convo:${[A, B].sort().join(':')}`);
  });

  it('never opens a transaction when the conversation already exists', async () => {
    const { s, prisma } = svc(null);
    prisma.conversation.findFirst.mockResolvedValue({ id: 'convo-old', members: [] });

    await expect(s.getOrCreateConversation(A, B)).resolves.toMatchObject({ id: 'convo-old' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
