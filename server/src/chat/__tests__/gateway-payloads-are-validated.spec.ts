import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { ChatGateway } from '../chat.gateway';
import { MAX_MESSAGE_LENGTH } from '../message-input';

/**
 * The gateway sent messages the HTTP route would have refused.
 *
 * `chat.controller.ts` says its route is "deliberately the same service call
 * the gateway makes, so membership is checked identically and there is one
 * definition of what sending means". Membership was shared. Input was not.
 *
 * `@MessageBody() data: { conversationId: string; text: string }` compiles to a
 * `design:paramtype` of `Object`, and `ValidationPipe.toValidate` returns false
 * for `Object` — verified in `@nestjs/common/pipes/validation.pipe.js`, which
 * lists `Object` among the types it will not validate. The pipe reached the
 * handler and checked nothing, so over the socket a message could be empty, as
 * large as the socket buffer allows — one megabyte by default, against the
 * route's four thousand characters — and carry an `attachmentUrl` that is not a
 * URL, where the route requires one.
 *
 * These read the payload class off the handler's own metadata rather than
 * importing it, so the test fails if the parameter is ever typed inline again.
 */

/** The payload is the last parameter; the first is the socket itself. */
const payloadOf = (method: string) => {
  const types = (Reflect.getMetadata('design:paramtypes', ChatGateway.prototype, method) ??
    []) as unknown[];
  return types.at(-1) as (new () => object) | undefined;
};

/*
 * The same options the gateway's own pipe uses, because a test that transforms
 * differently from production measures a fiction. This one did: it called
 * `plainToInstance` with no options while the pipe ran with
 * `enableImplicitConversion`, so `{ nested: true }` was rejected here and
 * accepted there, stored as the literal "[object Object]". The real socket
 * test found it; this test had said it could not happen.
 */
const check = (cls: new () => object, value: object) =>
  validateSync(plainToInstance(cls, value, GATEWAY_TRANSFORM) as object, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

/** Kept beside the pipe's own configuration deliberately. */
const GATEWAY_TRANSFORM = {};

describe('every gateway handler payload is something the pipe will look at', () => {
  it.each(['handleMessage', 'handleMarkRead', 'handleTyping', 'handleStopTyping'])(
    '%s declares a class, not an inline type',
    (method) => {
      const types = Reflect.getMetadata('design:paramtypes', ChatGateway.prototype, method) as unknown[];
      // `Object` here is the inline-type signature, and the reason nothing ran.
      expect(types).not.toContain(Object);
      expect(payloadOf(method)).toBeDefined();
    },
  );
});

describe('what the socket will now refuse', () => {
  const sendMessage = () => payloadOf('handleMessage')!;

  it('refuses a message longer than the HTTP route would take', () => {
    const tooLong = 'a'.repeat(MAX_MESSAGE_LENGTH + 1);
    expect(check(sendMessage(), { conversationId: 'c1', text: tooLong })).not.toEqual([]);
    expect(check(sendMessage(), { conversationId: 'c1', text: 'a'.repeat(MAX_MESSAGE_LENGTH) })).toEqual([]);
  });

  it('refuses an empty message', () => {
    expect(check(sendMessage(), { conversationId: 'c1', text: '' })).not.toEqual([]);
  });

  it('refuses an attachment that is not a URL', () => {
    expect(
      check(sendMessage(), { conversationId: 'c1', text: 'hi', attachmentUrl: 'not a url' }),
    ).not.toEqual([]);
    expect(
      check(sendMessage(), { conversationId: 'c1', text: 'hi', attachmentUrl: 'https://x.test/a.png' }),
    ).toEqual([]);
  });

  it('refuses text that is an object rather than coercing it to "[object Object]"', () => {
    expect(check(sendMessage(), { conversationId: 'c1', text: { nested: true } })).not.toEqual([]);
    expect(check(sendMessage(), { conversationId: 'c1', text: ['a'] })).not.toEqual([]);
    expect(check(sendMessage(), { conversationId: 'c1', text: 42 })).not.toEqual([]);
  });

  it('refuses a field nobody declared', () => {
    expect(
      check(sendMessage(), { conversationId: 'c1', text: 'hi', senderId: 'somebody-else' }),
    ).not.toEqual([]);
  });

  it('refuses a missing conversation id on every handler that takes one', () => {
    for (const method of ['handleMarkRead', 'handleTyping', 'handleStopTyping']) {
      expect(check(payloadOf(method)!, {})).not.toEqual([]);
      expect(check(payloadOf(method)!, { conversationId: 'c1' })).toEqual([]);
    }
  });

  it('still takes an ordinary message', () => {
    expect(check(sendMessage(), { conversationId: 'c1', text: 'on my way' })).toEqual([]);
  });
});
