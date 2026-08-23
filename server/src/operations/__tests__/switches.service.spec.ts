import { ServiceUnavailableException } from '@nestjs/common';

import { Switch, SwitchesService } from '../switches.service';

/**
 * The operational kill switches.
 *
 * ── The property that matters most ─────────────────────────────────────
 *
 * A kill switch that fails closed is an outage waiting for a database blip.
 * Every test below that looks like it is about error handling is really about
 * that: the absence of an answer must mean "running", because the alternative
 * is that a momentary Postgres problem halts every payment on the platform —
 * the exact incident this exists to shorten rather than cause.
 */
describe('operational switches', () => {
  const makeService = (impl: Partial<Record<string, unknown>> = {}) => {
    const featureFlag = {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({}),
      ...impl,
    };
    return { service: new SwitchesService({ featureFlag } as never), featureFlag };
  };

  it('treats an absent row as running', async () => {
    const { service } = makeService();
    // A switch that has never been thrown has no row, which is the ordinary
    // state of every one of these.
    expect(await service.isPaused(Switch.ESCROW_FUNDING)).toBe(false);
  });

  it('treats a database failure as running, not as paused', async () => {
    const { service } = makeService({
      findUnique: jest.fn().mockRejectedValue(new Error('connection refused')),
    });
    expect(await service.isPaused(Switch.PAYOUTS)).toBe(false);
  });

  it('honours a switch that has been thrown', async () => {
    const { service } = makeService({
      findUnique: jest.fn().mockResolvedValue({ enabled: true }),
    });
    expect(await service.isPaused(Switch.ESCROW_FUNDING)).toBe(true);
  });

  it('refuses with something a user can read, not a stack trace', async () => {
    const { service } = makeService({
      findUnique: jest.fn().mockResolvedValue({ enabled: true }),
    });

    await expect(service.assertRunning(Switch.ESCROW_FUNDING)).rejects.toThrow(
      ServiceUnavailableException,
    );
    // The reassurance is the point: somebody mid-payment needs to know nothing
    // was taken.
    await expect(service.assertRunning(Switch.ESCROW_FUNDING)).rejects.toThrow(/Nothing has been lost/);
  });

  it('lets a request through while nothing is thrown', async () => {
    const { service } = makeService();
    await expect(service.assertRunning(Switch.ESCROW_FUNDING)).resolves.toBeUndefined();
  });

  /**
   * The cache is on the funding path, so it must not turn one query into one
   * query per request — and must not outlive a change made by an operator on
   * this instance.
   */
  it('does not query again within the cache window', async () => {
    const { service, featureFlag } = makeService();

    await service.isPaused(Switch.ESCROW_FUNDING);
    await service.isPaused(Switch.ESCROW_FUNDING);
    await service.isPaused(Switch.ESCROW_FUNDING);

    expect(featureFlag.findUnique).toHaveBeenCalledTimes(1);
  });

  it('takes effect immediately on the instance that threw it', async () => {
    const { service, featureFlag } = makeService();

    await service.isPaused(Switch.ESCROW_FUNDING); // warms the cache as running
    featureFlag.findUnique = jest.fn().mockResolvedValue({ enabled: true });

    await service.set(Switch.ESCROW_FUNDING, true, 'staff-1');

    // Waiting out the TTL to see your own change would make the operator
    // wonder whether it worked and throw it twice.
    expect(await service.isPaused(Switch.ESCROW_FUNDING)).toBe(true);
  });

  it('reports every known switch, including ones never thrown', async () => {
    const { service } = makeService();
    const listed = await service.list();

    expect(listed.map((s) => s.key).sort()).toEqual(Object.values(Switch).sort());
    for (const row of listed) {
      expect(row.paused).toBe(false);
      expect(row.describes.length).toBeGreaterThan(0);
    }
  });
});
