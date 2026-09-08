import { ReferralConversionService } from '../referral-conversion.service';

/**
 * The loop, closed.
 *
 * `ReferralCode`, `Referral`, `Badge` and `UserBadge` all existed and nothing
 * ever moved a referral past `pending` — so `converted` was permanently zero,
 * `totalReferrals` never left its default, and the two badge tables had no
 * writer at all. An invitation went in and nothing came out.
 *
 * What decides a conversion is the part worth pinning: a **completed funded
 * deal**, never a sign-up. An account is an email address, and a growth loop
 * that pays for accounts collects accounts.
 */

const REFERRER = 'u-referrer';
const REFERRED = 'u-referred';

function makeService(
  over: {
    referral?: Record<string, unknown> | null;
    claimed?: number;
    awardThrows?: Error;
    updateThrows?: Error;
  } = {},
) {
  const referral =
    over.referral === undefined
      ? { id: 'r-1', referrerId: REFERRER, codeId: 'c-1', status: 'pending' }
      : over.referral;

  const tx = {
    referral: {
      updateMany: over.updateThrows
        ? jest.fn().mockRejectedValue(over.updateThrows)
        : jest.fn().mockResolvedValue({ count: over.claimed ?? 1 }),
    },
    referralCode: { update: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    referral: { findUnique: jest.fn().mockResolvedValue(referral) },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };
  const gamification = {
    checkAndAward: over.awardThrows
      ? jest.fn().mockRejectedValue(over.awardThrows)
      : jest.fn().mockResolvedValue({ checked: 1, awarded: ['b-verified-pro'] }),
  };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined) };

  return {
    service: new ReferralConversionService(prisma as never, gamification as never, notifier as never),
    prisma,
    tx,
    gamification,
    notifier,
  };
}

describe('a referred creator completes a funded deal', () => {
  it('converts the referral and counts it on the code', async () => {
    const { service, tx } = makeService();
    await expect(service.onDealCompleted(REFERRED)).resolves.toEqual({ converted: true });

    expect(tx.referral.updateMany.mock.calls[0][0].data.status).toBe('converted');
    expect(tx.referralCode.update.mock.calls[0][0].data.totalReferrals).toEqual({ increment: 1 });
  });

  it('re-checks both sides rather than granting the badge itself', async () => {
    /**
     * `checkAndAward` reads the conversion count from the database and decides.
     * Granting Verified Pro by hand here would be a second definition of who
     * deserves it, free to disagree with the first.
     */
    const { service, gamification } = makeService();
    await service.onDealCompleted(REFERRED);

    expect(gamification.checkAndAward.mock.calls.map((c: unknown[]) => c[0]).sort()).toEqual(
      [REFERRED, REFERRER].sort(),
    );
  });

  it('tells the referrer, once, keyed to the referral', async () => {
    const { service, notifier } = makeService();
    await service.onDealCompleted(REFERRED);

    const sent = notifier.notify.mock.calls[0][0];
    expect(sent.userId).toBe(REFERRER);
    expect(sent.key).toBe('referral.converted:r-1');
  });
});

describe('what must not convert', () => {
  it('does nothing for a creator nobody referred', async () => {
    const { service, prisma, tx } = makeService({ referral: null });
    await expect(service.onDealCompleted(REFERRED)).resolves.toEqual({ converted: false });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.referralCode.update).not.toHaveBeenCalled();
  });

  it('does not convert a referral twice on a second deal', async () => {
    const { service, tx } = makeService({ referral: { id: 'r-1', referrerId: REFERRER, codeId: 'c-1', status: 'converted' } });
    await expect(service.onDealCompleted(REFERRED)).resolves.toEqual({ converted: false });
    expect(tx.referral.updateMany).not.toHaveBeenCalled();
  });

  it('counts nothing when a concurrent release already claimed it', async () => {
    /**
     * Two releases landing together both read `pending`. The conditional update
     * is what makes one of them a no-op — and the increment sits inside the
     * same transaction, so the loser cannot count a referral the winner already
     * counted.
     */
    const { service, tx, notifier } = makeService({ claimed: 0 });
    await expect(service.onDealCompleted(REFERRED)).resolves.toEqual({ converted: false });
    expect(tx.referralCode.update).not.toHaveBeenCalled();
    expect(notifier.notify).not.toHaveBeenCalled();
  });
});

describe('it can never break a payment', () => {
  /**
   * This is called after the release transaction has committed. The money is
   * already recorded; a growth mechanic that could throw from there would turn
   * a successful payment into a failed request.
   */
  it('swallows a database failure', async () => {
    const { service } = makeService({ updateThrows: new Error('connection lost') });
    await expect(service.onDealCompleted(REFERRED)).resolves.toEqual({ converted: false });
  });

  it('still converts when the badge check fails', async () => {
    // The conversion is the durable fact; badges are derived and the next
    // `checkAndAward` picks them up.
    const { service, notifier } = makeService({ awardThrows: new Error('badge table locked') });
    await expect(service.onDealCompleted(REFERRED)).resolves.toEqual({ converted: true });
    expect(notifier.notify).toHaveBeenCalled();
  });
});
