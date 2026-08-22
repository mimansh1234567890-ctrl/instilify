import { ChatController } from '../chat.controller';

/**
 * Sending over HTTP.
 *
 * The gateway was the only write path, so a user whose socket had dropped
 * could read a conversation and had no way to reply. The route exists to make
 * that a slower send rather than no send — which only holds if it goes through
 * exactly the same service call, so membership is checked identically and
 * there is one definition of what sending means.
 */
function makeController(opts: { sendThrows?: Error } = {}) {
  const chatService = {
    sendMessage: opts.sendThrows
      ? jest.fn().mockRejectedValue(opts.sendThrows)
      : jest.fn().mockResolvedValue({ id: 'msg-1', text: 'hello' }),
  };
  const gateway = { broadcastMessage: jest.fn() };
  const aiAssistant = { chat: jest.fn() };
  return {
    controller: new ChatController(chatService as never, gateway as never, aiAssistant as never),
    chatService,
    gateway,
  };
}

const req = { user: { id: 'user-1' } };

describe('sending a message over HTTP', () => {
  it('persists through the same service the socket uses', async () => {
    const { controller, chatService } = makeController();
    await controller.sendMessage(req, 'convo-1', { text: 'hello' });
    // Membership is asserted inside sendMessage, so reusing it is what keeps
    // the two paths from drifting into different authorization.
    expect(chatService.sendMessage).toHaveBeenCalledWith('convo-1', 'user-1', 'hello', undefined);
  });

  it('takes the sender from the session, never the body', async () => {
    const { controller, chatService } = makeController();
    await controller.sendMessage(
      { user: { id: 'user-1' } },
      'convo-1',
      { text: 'hello', senderId: 'someone-else' } as never,
    );
    expect(chatService.sendMessage.mock.calls[0][1]).toBe('user-1');
  });

  it('broadcasts so anyone already connected sees it without reloading', async () => {
    const { controller, gateway } = makeController();
    await controller.sendMessage(req, 'convo-1', { text: 'hello' });
    expect(gateway.broadcastMessage).toHaveBeenCalledWith('convo-1', { id: 'msg-1', text: 'hello' });
  });

  it('passes an attachment through when there is one', async () => {
    const { controller, chatService } = makeController();
    await controller.sendMessage(req, 'convo-1', {
      text: 'see this',
      attachmentUrl: 'https://cdn.example.com/a.png',
    });
    expect(chatService.sendMessage.mock.calls[0][3]).toBe('https://cdn.example.com/a.png');
  });

  it('does not broadcast when the send was refused', async () => {
    // A non-member is rejected by the service; broadcasting anyway would leak
    // the message into a room they may not even belong to.
    const { controller, gateway } = makeController({ sendThrows: new Error('Not a member') });
    await expect(controller.sendMessage(req, 'convo-1', { text: 'hello' })).rejects.toThrow();
    expect(gateway.broadcastMessage).not.toHaveBeenCalled();
  });
});
