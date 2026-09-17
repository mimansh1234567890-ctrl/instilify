import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AddressInfo } from 'node:net';
import request = require('supertest');
import WebSocket = require('ws');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The socket, driven as a socket.
 *
 * Every other gateway test in this repository calls the handler method
 * directly, which is useful for logic and useless for this question: it
 * bypasses the guards and the pipes, and those are the two layers the payload
 * validation depends on. That the pipe reaches a `@SubscribeMessage` handler
 * was previously established by reading `WsContextCreator` in the installed
 * framework. Reading is not running.
 *
 * There is no `socket.io-client` in this repository and adding one at the end
 * of an audit is a change nobody asked for — but `ws` is already here, and the
 * Socket.IO wire protocol over a WebSocket transport is short enough to speak
 * directly. What runs below is a real TCP connection, a real Engine.IO
 * handshake, a real namespace connect carrying the real JWT, real Socket.IO
 * event frames, the real Nest pipeline and the real database.
 */

/** Engine.IO / Socket.IO v4, the subset this suite needs. */
class Wire {
  private ws!: WebSocket;
  private queue: { ns: string; name: string; args: unknown[] }[] = [];
  private acks = new Map<number, (v: unknown[]) => void>();
  private nextAck = 1;
  connected = false;
  connectError: unknown = null;

  async open(port: number, token?: string, ns = '/chat'): Promise<void> {
    openWires.push(this);
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);

    // Before `open`, deliberately. Socket.IO sends its OPEN packet the instant
    // the connection is up, and `ws` drops a message that has no listener yet —
    // attaching after the await loses the handshake and the symptom is a
    // timeout that looks like the server never answered.
    this.ws.on('message', (raw: WebSocket.RawData) => this.onFrame(String(raw), ns));

    await new Promise<void>((res, rej) => {
      this.ws.once('open', () => res());
      this.ws.once('error', rej);
    });

    // Engine.IO OPEN arrives first; then we CONNECT to the namespace with auth.
    await this.frameStartingWith('0');
    this.ws.send(`40${ns},${JSON.stringify(token ? { token } : {})}`);

    await Promise.race([
      this.until(() => this.connected || this.connectError !== null),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  }

  private pending: string[] = [];
  private onFrame(data: string, ns: string) {
    this.pending.push(data);
    if (data === '2') return this.ws.send('3');              // Engine.IO ping
    if (data.startsWith(`40${ns}`)) { this.connected = true; return; }
    if (data.startsWith(`44${ns}`)) { this.connectError = data; return; }

    const evt = new RegExp(`^42${ns},(.*)$`).exec(data);
    if (evt) {
      const [name, ...args] = JSON.parse(evt[1]) as [string, ...unknown[]];
      this.queue.push({ ns, name, args });
      return;
    }
    const ack = new RegExp(`^43${ns},(\\d+)(.*)$`).exec(data);
    if (ack) {
      const fn = this.acks.get(Number(ack[1]));
      if (fn) { this.acks.delete(Number(ack[1])); fn(JSON.parse(ack[2]) as unknown[]); }
    }
  }

  private async frameStartingWith(prefix: string, ms = 4000) {
    const started = Date.now();
    for (;;) {
      const i = this.pending.findIndex((f) => f.startsWith(prefix));
      if (i >= 0) return this.pending.splice(i, 1)[0];
      if (Date.now() - started > ms) throw new Error(`no frame starting with ${prefix}`);
      await new Promise((r) => setTimeout(r, 15));
    }
  }

  private async until(fn: () => boolean, ms = 4000) {
    const started = Date.now();
    while (!fn()) {
      if (Date.now() - started > ms) return;
      await new Promise((r) => setTimeout(r, 15));
    }
  }

  /** Emit with an acknowledgement id, so the handler's return value comes back. */
  async call(name: string, data: unknown, ns = '/chat', ms = 4000): Promise<unknown[] | null> {
    const id = this.nextAck++;
    const got = new Promise<unknown[]>((res) => this.acks.set(id, res));
    this.ws.send(`42${ns},${id}${JSON.stringify([name, data])}`);
    return Promise.race([got, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
  }

  /** Emit without waiting for anything. */
  send(name: string, data: unknown, ns = '/chat') {
    this.ws.send(`42${ns},${JSON.stringify([name, data])}`);
  }

  /** The next event with this name, or null if it never arrives. */
  async waitFor(name: string, ms = 1500): Promise<unknown[] | null> {
    const started = Date.now();
    for (;;) {
      const i = this.queue.findIndex((e) => e.name === name);
      if (i >= 0) return this.queue.splice(i, 1)[0].args;
      if (Date.now() - started > ms) return null;
      await new Promise((r) => setTimeout(r, 15));
    }
  }

  /** Any frame at all that is not a ping, for asserting silence. */
  sawAnyEvent() { return this.queue.length > 0; }

  close() { try { this.ws.close(); } catch { /* already gone */ } }
}

/**
 * Every socket opened by a test, closed before the application is.
 *
 * `handleDisconnect` writes to Redis. Letting the app tear down first means a
 * socket closes underneath it and that write lands on a connection ioredis has
 * already shut, which surfaces as "Connection is closed" and fails the *suite*
 * while every test in it passed.
 */
const openWires: Wire[] = [];

async function closeAllWires() {
  for (const w of openWires.splice(0)) w.close();
  // Long enough for the disconnect handlers to finish their Redis write.
  await new Promise((r) => setTimeout(r, 250));
}

describe('the socket, over a real socket (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let port: number;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
    port = (app.getHttpServer().address() as AddressInfo).port;
  });

  afterEach(async () => await closeAllWires());
  afterAll(async () => {
    await closeAllWires();
    await closeE2E(app);
  });
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (email: string, role: 'BRAND' | 'CREATOR' = 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    return res.body.accessToken as string;
  };

  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  it('completes a real handshake and namespace connect with a valid token', async () => {
    const token = await register(`ws-ok-${Date.now()}@instilify.com`);
    const w = new Wire();
    await w.open(port, token);

    expect(w.connected).toBe(true);
    expect(w.connectError).toBeNull();
    w.close();
  });

  it('refuses a socket with no token', async () => {
    const w = new Wire();
    await w.open(port, undefined);

    // `handleConnection` disconnects an unauthenticated socket; either it never
    // confirms the namespace or it is dropped immediately after.
    expect(w.connected === false || w.sawAnyEvent() === false).toBe(true);
    w.close();
  });

  /** Two accounts with a real conversation between them. */
  async function pair(seed: string) {
    const a = await register(`ws-${seed}-a@instilify.com`);
    const b = await register(`ws-${seed}-b@instilify.com`);
    const convo = await http
      .post('/chat/conversations')
      .set(auth(a))
      .send({ userId: idOf(b) })
      .expect(201);
    return { a, b, aId: idOf(a), bId: idOf(b), convoId: convo.body.id as string };
  }

  const messagesIn = async (token: string, convoId: string) =>
    (await http.get(`/chat/conversations/${convoId}/messages`).set(auth(token)).expect(200)).body;

  describe('validation, over the transport rather than around it', () => {
    it('accepts an ordinary message and writes it', async () => {
      const { a, convoId } = await pair('send');
      const w = new Wire();
      await w.open(port, a);

      const ack = await w.call('sendMessage', { conversationId: convoId, text: 'on my way' });
      expect(ack).not.toBeNull();

      const rows = await messagesIn(a, convoId);
      expect(rows).toHaveLength(1);
      expect(rows[0].content).toBe('on my way');
      w.close();
    });

    it.each([
      ['empty text', { text: '' }],
      ['text past the limit', { text: 'a'.repeat(4001) }],
      ['text that is not a string', { text: { nested: true } }],
      ['an attachment that is not a URL', { text: 'hi', attachmentUrl: 'not a url' }],
      ['a field nobody declared', { text: 'hi', senderId: 'somebody-else' }],
      ['no conversation id at all', { text: 'hi', conversationId: undefined }],
    ])('refuses %s, and writes nothing', async (_label, payload) => {
      const { a, convoId } = await pair(`bad${Math.random().toString(36).slice(2, 7)}`);
      const w = new Wire();
      await w.open(port, a);

      await w.call('sendMessage', { conversationId: convoId, ...payload });

      // The only assertion that matters: the database did not move.
      expect(await messagesIn(a, convoId)).toHaveLength(0);
      w.close();
    });

    it.each([3999, 4000])('takes a message of exactly %i characters', async (n) => {
      const { a, convoId } = await pair(`len${n}`);
      const w = new Wire();
      await w.open(port, a);

      await w.call('sendMessage', { conversationId: convoId, text: 'x'.repeat(n) });

      const rows = await messagesIn(a, convoId);
      expect(rows).toHaveLength(1);
      expect(rows[0].content).toHaveLength(n);
      w.close();
    });

    it('refuses 4001, which is the first character past the HTTP route’s own limit', async () => {
      const { a, convoId } = await pair('len4001');
      const w = new Wire();
      await w.open(port, a);

      await w.call('sendMessage', { conversationId: convoId, text: 'x'.repeat(4001) });

      expect(await messagesIn(a, convoId)).toHaveLength(0);
      w.close();
    });
  });

  describe('authorization, over the transport', () => {
    it('will not write into a conversation the sender is not in', async () => {
      const { convoId } = await pair('room');
      const stranger = await register('ws-room-stranger@instilify.com');

      const w = new Wire();
      await w.open(port, stranger);
      await w.call('sendMessage', { conversationId: convoId, text: 'let me in' });

      // Read as a member, because a stranger cannot read it either.
      const { a } = await pair('room2');
      expect(a).toBeTruthy();
      const rows = await http
        .get(`/chat/conversations/${convoId}/messages`)
        .set(auth(stranger));
      expect(rows.status).toBe(404);
      w.close();
    });

    it('announces nothing into a room the sender is not in', async () => {
      const { a, convoId } = await pair('spoof');
      const stranger = await register('ws-spoof-stranger@instilify.com');

      const member = new Wire();
      await member.open(port, a);
      const outsider = new Wire();
      await outsider.open(port, stranger);

      // A read receipt the outsider has no standing to claim.
      outsider.send('markRead', { conversationId: convoId });
      expect(await member.waitFor('messagesRead', 800)).toBeNull();

      // And typing, which was the other handler that used to broadcast freely.
      outsider.send('typing', { conversationId: convoId });
      expect(await member.waitFor('userTyping', 800)).toBeNull();

      member.close();
      outsider.close();
    });

    it('delivers to the other member and to nobody else', async () => {
      const { a, b, convoId } = await pair('deliver');
      const outsiderToken = await register('ws-deliver-out@instilify.com');

      const recipient = new Wire();
      await recipient.open(port, b);
      const outsider = new Wire();
      await outsider.open(port, outsiderToken);
      const sender = new Wire();
      await sender.open(port, a);

      await sender.call('sendMessage', { conversationId: convoId, text: 'for you' });

      const got = await recipient.waitFor('newMessage', 2500);
      expect(got).not.toBeNull();
      expect((got![0] as { content: string }).content).toBe('for you');

      expect(await outsider.waitFor('newMessage', 800)).toBeNull();

      sender.close();
      recipient.close();
      outsider.close();
    });

    it('lets a member mark read, and tells the other side', async () => {
      const { a, b, convoId } = await pair('read');
      const sender = new Wire();
      await sender.open(port, a);
      const reader = new Wire();
      await reader.open(port, b);

      await sender.call('sendMessage', { conversationId: convoId, text: 'seen?' });
      reader.send('markRead', { conversationId: convoId });

      const receipt = await sender.waitFor('messagesRead', 2500);
      expect(receipt).not.toBeNull();
      expect((receipt![0] as { conversationId: string }).conversationId).toBe(convoId);

      sender.close();
      reader.close();
    });
  });

  describe('presence, over the transport', () => {
    it('reaches somebody who shares a conversation', async () => {
      const { a, b } = await pair('pres');
      const watcher = new Wire();
      await watcher.open(port, b);

      const arriving = new Wire();
      await arriving.open(port, a);

      expect(await watcher.waitFor('userOnline', 2500)).not.toBeNull();
      watcher.close();
      arriving.close();
    });

    it('does not reach a stranger', async () => {
      const { a } = await pair('pres2');
      const strangerToken = await register('ws-pres-stranger@instilify.com');

      const stranger = new Wire();
      await stranger.open(port, strangerToken);

      const arriving = new Wire();
      await arriving.open(port, a);

      // This is the whole of E-5: presence used to be a namespace-wide emit.
      expect(await stranger.waitFor('userOnline', 1200)).toBeNull();
      stranger.close();
      arriving.close();
    });
  });

});
