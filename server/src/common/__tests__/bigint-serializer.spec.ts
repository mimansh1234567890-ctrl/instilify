import { firstValueFrom, of } from 'rxjs';

import { BigIntSerializerInterceptor } from '../bigint-serializer.interceptor';

/**
 * Without this, every endpoint returning money is a 500: JSON.stringify
 * throws outright on a BigInt.
 */

const run = (value: unknown) =>
  firstValueFrom(
    new BigIntSerializerInterceptor().intercept({} as never, { handle: () => of(value) } as never),
  );

it('is the difference between a response and a 500', async () => {
  const row = { id: 'w1', balance: 950000n };
  expect(() => JSON.stringify(row)).toThrow('BigInt');

  const serialisable = await run(row);
  expect(() => JSON.stringify(serialisable)).not.toThrow();
  expect(JSON.parse(JSON.stringify(serialisable))).toEqual({ id: 'w1', balance: 950000 });
});

it('converts nested and array values', async () => {
  const out = (await run({
    wallet: { balance: 950000n },
    transactions: [{ amount: -25000n }, { amount: 237500n }],
  })) as any;

  expect(out.wallet.balance).toBe(950000);
  expect(out.transactions[1].amount).toBe(237500);
});

it('keeps minor units on the wire rather than dividing by 100', async () => {
  // The conversion to rupees belongs at the display edge and nowhere else.
  const out = (await run({ balance: 950000n })) as { balance: number };
  expect(out.balance).toBe(950000);
});

it('preserves negatives', async () => {
  expect((await run({ amount: -25000n })) as unknown).toEqual({ amount: -25000 });
});

it('leaves Dates and Buffers alone', async () => {
  const date = new Date('2026-01-01');
  const buf = Buffer.from('hi');
  const out = (await run({ createdAt: date, blob: buf })) as any;
  // Walking these would turn them into bags of numbered keys.
  expect(out.createdAt).toBe(date);
  expect(out.blob).toBe(buf);
});

it('passes through primitives and null', async () => {
  expect(await run(null)).toBeNull();
  expect(await run('ok')).toBe('ok');
  expect(await run(42)).toBe(42);
});

it('converts a bare BigInt returned on its own', async () => {
  expect(await run(950000n)).toBe(950000);
});

it('does not flatten a class instance into a plain object', async () => {
  class Dto {
    constructor(public balance: bigint) {}
    get label() { return 'wallet'; }
  }
  const out = (await run(new Dto(1n))) as Dto;
  // Flattening would drop the getter the caller relies on.
  expect(out.label).toBe('wallet');
});
