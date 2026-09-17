/**
 * One definition of what a message may contain, for both ways of sending one.
 *
 * `chat.controller.ts` says the HTTP route is "deliberately the same service
 * call the gateway makes, so membership is checked identically and there is one
 * definition of what sending means". Membership was shared. Input was not: the
 * controller had a DTO class and the gateway had an inline object type, and an
 * inline type compiles to a `design:paramtype` of `Object` — which
 * `ValidationPipe.toValidate` returns false for. The pipe ran on the gateway
 * and skipped the payload, so every rule below applied on one path only.
 *
 * Keeping the number here means the two cannot drift apart again silently.
 */
export const MAX_MESSAGE_LENGTH = 4000;
