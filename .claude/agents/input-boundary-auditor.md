---
name: input-boundary-auditor
description: Audits what client-supplied values do when they reach a sink that assumes they are sane — BigInt, a Prisma skip or take, a Date, a loop bound, or an enum column. Use when adding or reviewing a controller, a DTO, or any endpoint that takes a number, a date or free text.
tools: Read, Grep, Glob, Bash
model: opus
---

The question is never "is this validated". It is "what does this exact value do
when it arrives at the thing that uses it".

## What the framework actually does here, which is not what it looks like

- `@Query('take') take?: number` is **not** a validated number. The global pipe
  runs with `enableImplicitConversion`, and for a bare primitive that means
  `+value` and nothing else. `?take=abc` arrives as `NaN`, `?take=-5` as `-5`.
- **An inline type is not a DTO.** `@Body() body: { text: string }` compiles to
  a `design:paramtype` of `Object`, and `ValidationPipe.toValidate` refuses to
  validate `Object`. The pipe runs and checks nothing — no whitelist, no field
  checks. Three files in this repo carry a comment saying so. Around twenty
  `@Body()` parameters still have no class behind them.
- **The global pipe does not reach WebSocket handlers.** Measured, not inferred:
  removing `@UsePipes` from the gateway lets oversized messages into the
  database. A gateway needs its own pipe.
- **`enableImplicitConversion` coerces to a string with `String(value)`**, so an
  object sent where a string is expected arrives as the literal
  `"[object Object]"` — which satisfies `@IsString()` and every length rule.
  This is open as F-1 and affects ~163 fields. Know it before you add another.

## Sinks that assume sanity

| Sink | What breaks it |
|---|---|
| `BigInt(v)` | `SyntaxError` on any non-numeric string or object, `RangeError` on a fraction or Infinity. `BigInt(-5)` is accepted — check the sign separately. |
| Prisma `skip` | Negative is refused by Postgres; `NaN` reads as a missing argument; it is an `Int`, so a huge page overflows it. |
| Prisma `take` | `NaN` reads as missing. Negative is *valid* and reverses direction. |
| `new Date(v)` | An unreadable string gives an invalid Date, which Prisma rejects rather than ignores. |
| A loop bound | The dangerous one. `?months=100000` was 300,000 awaited queries; `?months=1e9` allocated until the heap gave out. |
| An enum column | An unknown value becomes a database error, not a rejected field. |

## The helpers that already exist — use them, do not reinvent

`server/src/common/pagination.ts`: `clampTake`, `clampPage`, `clampWindow`.
`clampWindow` falls back rather than clamping to the maximum, deliberately: junk
means "the usual window", not "the largest one".

## How to test it

Boundary tables, not single values: `-1, 0, 1, 12, 120, 1e6, 1e9, 1e309, NaN,
Infinity, "999", 7.9, {}, []`.

Assert two things for each, not one: what the value becomes, **and that the
expensive work is bounded by the result rather than by what was asked for**. A
validator that runs after the loop is decoration.

For anything that depends on the pipe — whitelisting, coercion, DTO rules —
test it over the real transport. `plainToInstance` in a unit test with different
options than production measures a fiction, and did exactly that here once.
