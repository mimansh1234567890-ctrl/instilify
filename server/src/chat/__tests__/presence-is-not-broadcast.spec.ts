import { ChatGateway } from '../chat.gateway';

/**
 * Presence went to everybody connected, not to the people it concerns.
 *
 * `handleConnection` and `handleDisconnect` both used `this.server.emit`, which
 * on a namespaced gateway reaches every socket in the namespace. So any
 * signed-in account learned the moment any other account came online or went
 * away — someone they have never worked with, never messaged, and have no
 * relationship to.
 *
 * One event is harmless. Repeated over days it is a working pattern: when a
 * brand's team starts, when a particular creator is at their desk, when
 * somebody has stopped logging in at all. Nothing in the product renders that
 * and nobody agreed to publish it.
 *
 * The conversation rooms are the right audience: a thread exists because two
 * people agreed to talk.
 */

function makeGateway(conversations: { id: string }[]) {
  const chatService = {
    getConversations: jest.fn().mockResolvedValue(conversations),
    isMember: jest.fn().mockResolvedValue(true),
  };
  const jwt = { verify: jest.fn().mockReturnValue({ sub: 'u-1' }) };
  const redis = {
    setCache: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };

  const gateway = new ChatGateway(chatService as never, jwt as never, redis as never);

  const serverEmit = jest.fn();
  (gateway as unknown as { server: unknown }).server = { emit: serverEmit, to: jest.fn(() => ({ emit: jest.fn() })) };

  const roomEmit = jest.fn();
  const to = jest.fn(() => ({ emit: roomEmit }));
  const joined: string[] = [];
  const client = {
    id: 'sock-1',
    handshake: { auth: { token: 't' }, headers: {}, query: {} },
    join: jest.fn((room: string) => { joined.push(room); }),
    to,
    disconnect: jest.fn(),
  };

  return { gateway, client: client as never, serverEmit, to, roomEmit, joined, chatService };
}

const ROOMS = [{ id: 'c-1' }, { id: 'c-2' }];

describe('coming online', () => {
  it('tells the conversations, and nobody else', async () => {
    const { gateway, client, serverEmit, to, roomEmit } = makeGateway(ROOMS);

    await gateway.handleConnection(client);

    // The whole defect in one assertion.
    expect(serverEmit).not.toHaveBeenCalled();

    expect(to).toHaveBeenCalledWith('convo:c-1');
    expect(to).toHaveBeenCalledWith('convo:c-2');
    expect(roomEmit).toHaveBeenCalledWith('userOnline', { userId: 'u-1' });
    expect(roomEmit).toHaveBeenCalledTimes(2);
  });

  it('tells nobody at all when the account shares no conversation', async () => {
    const { gateway, client, serverEmit, roomEmit } = makeGateway([]);

    await gateway.handleConnection(client);

    expect(serverEmit).not.toHaveBeenCalled();
    expect(roomEmit).not.toHaveBeenCalled();
  });
});

describe('going offline', () => {
  it('tells the same rooms, read again because the socket has already left them', async () => {
    const { gateway, client, serverEmit, to, roomEmit, chatService } = makeGateway(ROOMS);

    await gateway.handleConnection(client);
    serverEmit.mockClear(); to.mockClear(); roomEmit.mockClear();

    await gateway.handleDisconnect(client);

    expect(serverEmit).not.toHaveBeenCalled();
    expect(chatService.getConversations).toHaveBeenCalledTimes(2);
    expect(to).toHaveBeenCalledWith('convo:c-1');
    expect(roomEmit).toHaveBeenCalledWith('userOffline', { userId: 'u-1' });
  });

  it('says nothing while another socket for the same account is still open', async () => {
    const { gateway, client, roomEmit } = makeGateway(ROOMS);

    await gateway.handleConnection(client);
    await gateway.handleConnection({ ...(client as object), id: 'sock-2' } as never);
    roomEmit.mockClear();

    await gateway.handleDisconnect(client);

    expect(roomEmit).not.toHaveBeenCalled();
  });
});
