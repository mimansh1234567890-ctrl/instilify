import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Logger, UsePipes, ValidationPipe } from '@nestjs/common';
import { IsOptional, IsString, IsUrl, Length } from 'class-validator';
import { Server, Socket } from 'socket.io';
import { WsException } from '@nestjs/websockets';
import { ChatService } from './chat.service';
import { MAX_MESSAGE_LENGTH } from './message-input';
import { RedisService } from '../common/redis.service';

/**
 * The same allowlist the HTTP side uses.
 *
 * This gateway was `origin: '*'` while `main.ts` enforced a list, so any page
 * on any site could open a socket with a token it had got hold of and read a
 * user's conversations. Native clients send no Origin at all, which is why an
 * absent one is allowed — matching the HTTP behaviour rather than inventing a
 * second policy.
 */
const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:8081,http://localhost:3000')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

/**
 * Payload classes, because an inline type is not validated.
 *
 * `@MessageBody() data: { conversationId: string; text: string }` compiles to a
 * `design:paramtype` of `Object`, and `ValidationPipe.toValidate` returns false
 * for `Object` — so the pipe ran and checked nothing. Every rule the HTTP route
 * enforces was absent here: a message could be empty, could be as large as the
 * socket buffer allows (one megabyte by default, against the route's four
 * thousand characters), and `attachmentUrl` could be any string at all where
 * the route requires a URL.
 */
class ConversationPayload {
  @IsString() @Length(1, 100) conversationId: string;
}

class SendMessagePayload extends ConversationPayload {
  @IsString() @Length(1, MAX_MESSAGE_LENGTH) text: string;
  @IsOptional() @IsUrl({ require_tld: false }) attachmentUrl?: string;
}

/**
 * Declared here because nothing else validates a socket message.
 *
 * This comment used to say the global pipe reaches gateway handlers too, and
 * that this declaration was for the error shape. That was read out of
 * `WsContextCreator` rather than measured, and measurement disagrees: removing
 * the four `@UsePipes` below makes five transport-level tests fail, and an
 * oversized or empty message is written to the database. The global pipe does
 * not apply here. This is the only validation on the socket, not a clearer
 * version of validation that already existed.
 *
 * The `WsException` still matters for a second reason: a `BadRequestException`
 * raised in a socket context reaches the client as a bare "Internal server
 * error", which is neither true nor useful.
 */
const wsValidation = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  /*
   * No implicit conversion, unlike the global pipe, and the difference is the
   * point. `enableImplicitConversion` coerces with `String(value)`, so an
   * object sent as `text` arrives at `@IsString()` already converted to the
   * literal "[object Object]" — fifteen characters, which is a valid message.
   * A real socket test caught it storing exactly that.
   *
   * Every field in these payloads is a string. Coercion buys nothing here and
   * costs the one check that matters.
   */
  exceptionFactory: (errors) =>
    new WsException(
      errors
        .flatMap((e) => Object.values(e.constraints ?? {}))
        .join('; ') || 'That message could not be accepted',
    ),
});

@WebSocketGateway({
  cors: {
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) =>
      cb(null, !origin || allowedOrigins.includes(origin)),
    credentials: true,
  },
  namespace: '/chat',
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  // userId -> Set<socketId>
  private onlineUsers = new Map<string, Set<string>>();
  private readonly log = new Logger(ChatGateway.name);

  constructor(
    private chatService: ChatService,
    private jwtService: JwtService,
    private redis: RedisService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token = client.handshake.auth?.token || client.handshake.headers?.authorization?.split(' ')[1];
      if (!token) { client.disconnect(); return; }

      const payload = this.jwtService.verify(token);
      const userId = payload.sub;

      // Store user ID on socket
      (client as any).userId = userId;

      // Track online status
      if (!this.onlineUsers.has(userId)) {
        this.onlineUsers.set(userId, new Set());
      }
      this.onlineUsers.get(userId)!.add(client.id);

      /*
        * `void` on each `join` below, not `await`.
        *
        * `Socket.join` is typed `void | Promise<void>`: it is synchronous under
        * the in-memory adapter this server runs, and returns a promise only
        * under a multi-node adapter such as `@socket.io/redis-adapter`. None is
        * configured. If one is ever added for horizontal scaling these three
        * calls have to become `await`, and the race the comment in
        * `handleSendMessage` describes comes back — joining would no longer
        * have finished before the broadcast.
        */
      // Join personal room
      void client.join(`user:${userId}`);

      // Join all conversation rooms
      const conversations = await this.chatService.getConversations(userId);
      const rooms = conversations.map((convo) => `convo:${convo.id}`);
      for (const room of rooms) {
        void client.join(room);
      }

      /**
       * Presence goes to the people it concerns, not to everybody connected.
       *
       * This was `this.server.emit`, which on a namespaced gateway reaches
       * every socket in the namespace — so any signed-in account learned the
       * moment any other account came online or went away, whatever their
       * relationship. Repeated over days that is a working pattern: when a
       * brand's team starts, when a particular creator is at their desk, when
       * somebody stops logging in. Nobody asked for that and nothing renders
       * it.
       *
       * The conversation rooms are exactly the right audience: a thread exists
       * because two people agreed to talk, and theirs is the only screen with
       * anywhere to put this. `client.to` rather than `server.to`, so the
       * arriving socket is not told about itself.
       */
      for (const room of rooms) {
        client.to(room).emit('userOnline', { userId });
      }
      this.log.log(`User ${userId} connected (socket: ${client.id})`);
    } catch {
      client.disconnect();
    }
  }

  /**
   * Presence lives in this process, and deliberately not in Redis.
   *
   * A `online:{userId}` key was written on connect and deleted on disconnect,
   * and **nothing anywhere read it** — two round trips per socket lifecycle for
   * state nobody consulted. Removed rather than left, because it was worse
   * than unused: the delete fires when `onlineUsers` — an in-process Map — has
   * no sockets left for that user, so on a second instance it would have
   * marked somebody offline while their other device was still connected. The
   * first person to read that key would have inherited a bug.
   *
   * Presence across instances needs a set keyed per socket with a refreshed
   * expiry, and a reason to exist. Neither is here yet.
   */
  async handleDisconnect(client: Socket) {
    const userId = (client as any).userId;
    if (!userId) return;

    const sockets = this.onlineUsers.get(userId);
    sockets?.delete(client.id);

    if (!sockets || sockets.size === 0) {
      this.onlineUsers.delete(userId);

      /*
       * Same audience as `userOnline`, read again rather than remembered.
       *
       * Socket.io clears a socket's rooms before `disconnect` fires, and a
       * list captured at connect time would miss a conversation opened during
       * the session. One query on a disconnect is not a cost worth trading
       * correctness for.
       */
      const conversations = await this.chatService.getConversations(userId).catch(() => []);
      for (const convo of conversations) {
        client.to(`convo:${convo.id}`).emit('userOffline', { userId });
      }
      this.log.log(`User ${userId} disconnected`);
    }
  }

  /**
   * Broadcasts a message that was persisted somewhere else.
   *
   * The HTTP send path uses this so a message posted over HTTP still reaches
   * everyone already sitting in the room. Without it, the fallback would save
   * the message and nobody else would see it until they reloaded — which is
   * the same "it vanished" bug the room-join race caused, arriving a different
   * way.
   */
  broadcastMessage(conversationId: string, message: unknown) {
    this.server?.to(`convo:${conversationId}`).emit('newMessage', message);
  }

  @SubscribeMessage('sendMessage')
  @UsePipes(wsValidation)
  async handleMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: SendMessagePayload,
  ) {
    const userId = (client as any).userId;
    if (!userId) return;

    // Throws if the sender is not a member, so this both persists and
    // authorises.
    const message = await this.chatService.sendMessage(
      data.conversationId, userId, data.text, data.attachmentUrl,
    );

    // Joining here as well as on connect closes a race: `handleConnection`
    // joins the user's rooms after an await, so a message sent in that window
    // was saved but broadcast to a room the sender had not joined — it
    // persisted and then appeared to vanish. Membership is already proven
    // above, and joining twice is a no-op.
    void client.join(`convo:${data.conversationId}`);

    // Broadcast to all participants in the conversation
    this.server.to(`convo:${data.conversationId}`).emit('newMessage', message);

    return message;
  }

  @SubscribeMessage('markRead')
  @UsePipes(wsValidation)
  async handleMarkRead(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: ConversationPayload,
  ) {
    const userId = (client as any).userId;
    if (!userId) return;

    /**
     * Membership first, like every other handler here.
     *
     * `markRead` is safe on its own — its `updateMany` is scoped to
     * `{ conversationId, userId }`, so a non-member updates nothing. The emit
     * below was not scoped to anything: it went to `convo:<id>` whether or not
     * a row had changed, so anyone who knew a conversation id could inject a
     * false "they read your message" into a conversation they are not in.
     *
     * Not a disclosure — they never join the room, so nothing comes back — but
     * `typing` and `stopTyping` both check this and `sendMessage` lets the
     * service throw. This was the one handler that did neither and still
     * broadcast.
     */
    if (!(await this.chatService.isMember(data.conversationId, userId))) return;

    await this.chatService.markRead(data.conversationId, userId);
    this.server.to(`convo:${data.conversationId}`).emit('messagesRead', {
      conversationId: data.conversationId,
      userId,
    });
  }

  @SubscribeMessage('typing')
  @UsePipes(wsValidation)
  async handleTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: ConversationPayload,
  ) {
    const userId = (client as any).userId;
    if (!userId) return;

    /**
     * Membership, before broadcasting anything into the room.
     *
     * `sendMessage` is authorised because the service refuses a non-member,
     * and `markRead` is safe because it updates the caller's own membership
     * row and matches nothing for anyone else. Typing had neither: any
     * connected user could emit into any conversation id and put their name in
     * front of two people they have nothing to do with. Not a data leak — they
     * learn nothing — but being able to appear inside someone else's
     * conversation is not a thing to leave open.
     */
    if (!(await this.chatService.isMember(data.conversationId, userId))) return;

    client.to(`convo:${data.conversationId}`).emit('userTyping', {
      conversationId: data.conversationId,
      userId,
    });
  }

  @SubscribeMessage('stopTyping')
  @UsePipes(wsValidation)
  async handleStopTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: ConversationPayload,
  ) {
    const userId = (client as any).userId;
    if (!userId) return;

    // Same reasoning as `typing` above.
    if (!(await this.chatService.isMember(data.conversationId, userId))) return;

    client.to(`convo:${data.conversationId}`).emit('userStoppedTyping', {
      conversationId: data.conversationId,
      userId,
    });
  }

  /** Check if a user is currently online. */
  isOnline(userId: string): boolean {
    return this.onlineUsers.has(userId) && this.onlineUsers.get(userId)!.size > 0;
  }
}
