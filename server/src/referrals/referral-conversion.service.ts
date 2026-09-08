import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';
import { GamificationService } from '../gamification/gamification.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { NotificationType } from '@prisma/client';

/**
 * Where the referral loop actually closes.
 *
 * ── What was missing ───────────────────────────────────────────────────
 *
 * `ReferralCode`, `Referral`, `Badge` and `UserBadge` all existed, and
 * `ReferralsService` could issue a code and record that somebody signed up with
 * one. Nothing ever moved a `Referral` past `pending`. So `converted` was
 * always zero, `totalReferrals` never left its default, and the two badge
 * tables had no writer at all — an invitation went in and nothing came out.
 *
 * ── Why the trigger is a released escrow ───────────────────────────────
 *
 * Not the sign-up. An account is an email address; rewarding one pays for
 * addresses, and a growth loop that pays for addresses gets addresses. The
 * conversion fires when the referred party completes a **funded deal** — money
 * a brand actually paid, released against work a brand actually approved.
 *
 * That is the same standard the creator score holds itself to (settled
 * outcomes, never followers), and it makes the cheapest way to earn the reward
 * the honest one: bring somebody who really works.
 *
 * ── Both sides, and why ────────────────────────────────────────────────
 *
 * The badge goes to the referrer and to the referred. It takes both of them for
 * a deal to have happened, and the badge is a claim about that deal rather than
 * about either person's generosity.
 */
@Injectable()
export class ReferralConversionService {
  private readonly log = new Logger(ReferralConversionService.name);

  constructor(
    private prisma: PrismaService,
    private gamification: GamificationService,
    private notifier: DealNotifier,
  ) {}

  /**
   * Converts the referral that brought this creator, if there is one and it has
   * not converted already.
   *
   * Idempotent by conditional update, the same pattern the escrow claim uses: a
   * second released escrow for the same creator changes no rows and returns
   * without touching a counter. That matters because this is called from the
   * release path, which providers and people both retry.
   *
   * Never throws. It is called after the money has already moved and is
   * committed; a growth mechanic must not be able to fail a payment, and there
   * is nothing here a caller could do about a failure anyway.
   */
  async onDealCompleted(referredUserId: string): Promise<{ converted: boolean }> {
    try {
      const referral = await this.prisma.referral.findUnique({
        where: { referredId: referredUserId },
        select: { id: true, referrerId: true, codeId: true, status: true },
      });
      if (!referral || referral.status !== 'pending') return { converted: false };

      /**
       * The claim, and the counter, in one transaction.
       *
       * `updateMany` scoped to `status: 'pending'` is what makes two concurrent
       * releases safe: one changes a row and one changes none, and only the
       * winner increments. Incrementing outside the claim would count a
       * referral once per completed deal rather than once.
       */
      const claimed = await this.prisma.$transaction(async (tx) => {
        const result = await tx.referral.updateMany({
          where: { id: referral.id, status: 'pending' },
          data: { status: 'converted', convertedAt: new Date() },
        });
        if (result.count === 0) return false;

        await tx.referralCode.update({
          where: { id: referral.codeId },
          data: { totalReferrals: { increment: 1 } },
        });
        return true;
      });
      if (!claimed) return { converted: false };

      /**
       * Both sides are re-checked, not granted directly.
       *
       * `checkAndAward` reads `referralConversions` from the database and
       * decides, so this cannot award a badge to somebody who does not qualify
       * — and it picks up every other badge the same deal may have earned them
       * at the same time. Granting Verified Pro here by hand would be a second
       * definition of who deserves it.
       */
      for (const userId of [referral.referrerId, referredUserId]) {
        await this.gamification.checkAndAward(userId).catch((err) => {
          this.log.error(`Referral converted but badges failed for ${userId}: ${String(err)}`);
        });
      }

      await this.notifier.notify({
        userId: referral.referrerId,
        key: `referral.converted:${referral.id}`,
        type: NotificationType.SYSTEM,
        title: 'Someone you invited got paid',
        body: 'A creator who joined on your invitation has completed their first paid deal. You are both Verified Pro.',
        data: { referralId: referral.id },
      });

      return { converted: true };
    } catch (err) {
      // Logged, never rethrown: the deal is settled and the money is recorded.
      this.log.error(`Referral conversion failed for ${referredUserId}: ${String(err)}`);
      return { converted: false };
    }
  }
}
