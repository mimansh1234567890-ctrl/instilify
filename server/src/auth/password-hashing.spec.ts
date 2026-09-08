import { hash, verify } from '@node-rs/bcrypt';
import { ABSENT_ACCOUNT_HASH, BCRYPT_COST } from './auth.service';

/**
 * These guard two properties that were both broken and both invisible: the
 * hashing has to stay off the event loop, and an unknown email has to cost the
 * same as a wrong password.
 */
describe('password hashing', () => {
  jest.setTimeout(30_000);

  describe('the hash used when an account does not exist', () => {
    it('is a well-formed bcrypt hash', () => {
      // The previous value looked like one and was not, so bcrypt rejected it
      // on sight instead of doing the work the delay depends on.
      expect(ABSENT_ACCOUNT_HASH).toMatch(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/);
    });

    it('costs real work to reject, so an unknown email is not measurably cheaper', async () => {
      const real = await hash('the-users-actual-password', BCRYPT_COST);

      const time = async (fn: () => Promise<unknown>) => {
        const at = process.hrtime.bigint();
        await fn();
        return Number(process.hrtime.bigint() - at) / 1e6;
      };

      /**
       * The **fastest** of several runs, not a single one.
       *
       * This is a measurement of CPU work, and the only thing scheduling can do
       * to a measurement of CPU work is make it slower. So the minimum is the
       * closest reading to the truth, and taking one sample each instead meant
       * the result depended on which of the two happened to be descheduled —
       * under a full parallel suite on a busy machine, often enough to fail.
       * It passed whenever anybody ran it alone to investigate.
       */
      const fastest = async (fn: () => Promise<unknown>) => {
        let best = Infinity;
        for (let i = 0; i < 3; i++) best = Math.min(best, await time(fn));
        return best;
      };

      const wrongPassword = await fastest(() => verify('wrong', real));
      const unknownEmail = await fastest(() => verify('wrong', ABSENT_ACCOUNT_HASH));

      // The bug produced ~1ms against ~454ms. Comparing against the real
      // measurement rather than a fixed number keeps this meaningful on any
      // machine; half is far outside normal variance but nowhere near 450x.
      expect(unknownEmail).toBeGreaterThan(wrongPassword / 2);
    });

    it('cannot be logged into', async () => {
      for (const guess of ['', 'password', 'password123', ABSENT_ACCOUNT_HASH]) {
        expect(await verify(guess, ABSENT_ACCOUNT_HASH)).toBe(false);
      }
    });
  });

  describe('the implementation', () => {
    it('reads hashes written by the bcryptjs it replaced', async () => {
      // Stored passwords predate the swap, so this is what makes it safe.
      const legacy = '$2a$12$4kHqPZTvXeVfLBTFbGBiUuVnJUAmWLxjWvTZDLu.CBFDqOEDLsyBu';
      const jsHashed = await import('bcryptjs').then((b) => b.hash('password123', 12));
      expect(await verify('password123', jsHashed)).toBe(true);
      expect(await verify('password123', legacy)).toBe(false);
    });

    it('leaves the event loop responsive while hashing concurrently', async () => {
      // The property that actually matters: while passwords are being hashed,
      // everything else the process owes — timers, webhooks, health probes —
      // still gets served. Pure-JS bcrypt stalled this for 1546ms.
      let worstLagMs = 0;
      let last = process.hrtime.bigint();
      const timer = setInterval(() => {
        const now = process.hrtime.bigint();
        const lag = Number(now - last) / 1e6 - 20;
        last = now;
        if (lag > worstLagMs) worstLagMs = lag;
      }, 20);

      try {
        await Promise.all(
          Array.from({ length: 8 }, () => hash('password123', BCRYPT_COST)),
        );
      } finally {
        clearInterval(timer);
      }

      // Generous next to the 2ms measured, and still two orders of magnitude
      // below the 1546ms this is here to prevent coming back.
      expect(worstLagMs).toBeLessThan(500);
    });
  });
});
