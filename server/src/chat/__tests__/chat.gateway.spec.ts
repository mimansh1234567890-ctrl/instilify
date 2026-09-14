import { ChatGateway } from '../chat.gateway';

/**
 * A socket handler that broadcasts has to authorise first.
 *
 * WebSockets do not go through `JwtAuthGuard` or any controller guard, so every
 * handler in this gateway carries its own check: `sendMessage` lets
 * `chatService.sendMessage` throw before it joins the named room, and `typing`
 * and `stopTyping` both call `isMember`.
 *
 * `markRead` did neither and still emitted. `chatService.markRead` is safe on
 * its own — its `updateMany` is scoped to `{ conversationId, userId }`, so a
 * non-member changes nothing — but the emit that followed went to
 * `convo:<id>` whether or not a row had been touched. Anyone holding a
 * conversation id could inject a false "they read your message" into a
 * conversation they had no part in.
 *
 * Not a disclosure: the attacker never joins the room, so nothing comes back.
 * It is a spoof, and it was the one handler out of step with the other three.
 */

function makeGateway(isMember: boolean) {
  const chatService = {
    isMember: jest.fn().mockResolvedValue(isMember),
    markRead: jest.fn().mockResolvedValue(undefined),
  };
  const gateway = new ChatGateway(chatService as never, {} as never, {} as never);
  const emit = jest.fn();
  (gateway as unknown as { server: unknown }).server = { to: jest.fn(() => ({ emit })) };
  return { gateway, chatService, emit };
}

const socket = (userId?: string) => ({ userId }) as never;

describe('markRead over the socket', () => {
  it('marks and announces for a member', async () => {
    const { gateway, chatService, emit } = makeGateway(true);

    await gateway.handleMarkRead(socket('u-member'), { conversationId: 'c-1' });

    expect(chatService.markRead).toHaveBeenCalledWith('c-1', 'u-member');
    expect(emit).toHaveBeenCalledWith('messagesRead', { conversationId: 'c-1', userId: 'u-member' });
  });

  it('announces nothing for somebody who is not in the conversation', async () => {
    const { gateway, chatService, emit } = makeGateway(false);

    await gateway.handleMarkRead(socket('u-stranger'), { conversationId: 'c-1' });

    expect(chatService.markRead).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('ignores a socket with no authenticated user', async () => {
    // `handleConnection` verifies the JWT and stamps `userId`; a socket without
    // one never got past it, and must not be able to reach a handler either.
    const { gateway, chatService, emit } = makeGateway(true);

    await gateway.handleMarkRead(socket(undefined), { conversationId: 'c-1' });

    expect(chatService.isMember).not.toHaveBeenCalled();
    expect(chatService.markRead).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
