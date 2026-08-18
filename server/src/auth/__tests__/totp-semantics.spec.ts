import { NobleCryptoPlugin, ScureBase32Plugin, TOTP } from 'otplib';

/**
 * What otplib actually does, pinned against a fixed clock.
 *
 * The replay guard is built out of two library options whose behaviour was
 * assumed rather than read, and the assumption cost three end-to-end tests and
 * a wrong diagnosis. This encodes the real semantics so a version bump that
 * changes them fails here, loudly, instead of quietly weakening the second
 * factor.
 */
const totp = new TOTP({ crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });

const EPOCH = 1_700_000_000; // seconds, fixed — nothing here depends on the wall clock
const PERIOD = 30;
const STEP = Math.floor(EPOCH / PERIOD);

describe('otplib time-step semantics', () => {
  let secret: string;
  const code: Record<number, string> = {};

  beforeAll(async () => {
    secret = totp.generateSecret();
    for (const d of [-1, 0, 1, 2]) {
      code[d] = await totp.generate({ secret, epoch: EPOCH + d * PERIOD });
    }
  });

  const check = (token: string, opts: Record<string, unknown>) =>
    totp.verify(token, { secret, epoch: EPOCH, ...opts }) as Promise<{
      valid: boolean;
      timeStep?: number;
    }>;

  it('takes epoch in seconds, not milliseconds', async () => {
    // The mistake that started this: Date.now() is milliseconds, and passing it
    // as an epoch asks for a code roughly fifty thousand years away.
    const asSeconds = await totp.generate({ secret, epoch: EPOCH });
    const asMillis = await totp.generate({ secret, epoch: EPOCH * 1000 });
    expect(asMillis).not.toBe(asSeconds);
  });

  describe('with no step consumed yet', () => {
    it('accepts the current step', async () => {
      await expect(check(code[0], {})).resolves.toMatchObject({ valid: true, timeStep: STEP });
    });

    it('rejects an adjacent step without tolerance', async () => {
      // Tolerance is what admits drift; without it the window is one step.
      await expect(check(code[1], {})).resolves.toMatchObject({ valid: false });
      await expect(check(code[-1], {})).resolves.toMatchObject({ valid: false });
    });

    it('admits one step either side at 30 seconds of tolerance', async () => {
      // epochTolerance is in SECONDS and widens the window both ways.
      await expect(check(code[1], { epochTolerance: 30 })).resolves.toMatchObject({ valid: true });
      await expect(check(code[-1], { epochTolerance: 30 })).resolves.toMatchObject({ valid: true });
    });

    it('does not reach two steps out at 30 seconds of tolerance', async () => {
      await expect(check(code[2], { epochTolerance: 30 })).resolves.toMatchObject({ valid: false });
    });
  });

  describe('once a step has been consumed', () => {
    it('refuses that same step again', async () => {
      // The security property the whole guard exists for.
      await expect(check(code[0], { afterTimeStep: STEP })).resolves.toMatchObject({ valid: false });
    });

    it('still refuses it when drift tolerance is allowed', async () => {
      // Tolerance must not become a way back into an already-spent step.
      await expect(check(code[0], { afterTimeStep: STEP, epochTolerance: 30 }))
        .resolves.toMatchObject({ valid: false });
    });

    it('refuses an earlier step', async () => {
      await expect(check(code[-1], { afterTimeStep: STEP, epochTolerance: 30 }))
        .resolves.toMatchObject({ valid: false });
    });

    it('accepts the next step, so a user is not locked out until the window turns', async () => {
      // This is the row that proves the production code was always right: after
      // enrolment consumes step T, the code a user reads next still works.
      await expect(check(code[1], { afterTimeStep: STEP, epochTolerance: 30 }))
        .resolves.toMatchObject({ valid: true, timeStep: STEP + 1 });
    });
  });

  it('reports the step it matched, which is what gets persisted', async () => {
    const result = await check(code[1], { afterTimeStep: STEP, epochTolerance: 30 });
    // Persisting this value is what makes the next verification refuse it.
    expect(result.timeStep).toBe(STEP + 1);
  });
});
