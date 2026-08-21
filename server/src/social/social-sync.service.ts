import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SocialAccountStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { decryptSecret, encryptSecret } from '../auth/secret-crypto';
import { ScheduledTaskService } from '../scheduler/scheduled-task.service';
import { SOCIAL_PROVIDERS } from './providers/social-provider.interface';

/** 24 hours between syncs. */
const SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Fetches audience metrics from provider APIs and writes snapshots.
 *
 * Called by the scheduler when an `audience-sync` task fires. The handler:
 *
 * 1. Loads the social account (fails gracefully if missing or disconnected)
 * 2. Decrypts the access token
 * 3. Refreshes if expired
 * 4. Calls the provider for current metrics
 * 5. Writes an AudienceSnapshot row
 * 6. Schedules the next sync in 24h
 *
 * **A provider failure never leaks a secret.** Catch blocks log the status
 * code, never the response body or the token value.
 */
@Injectable()
export class SocialSyncService {
  private readonly log = new Logger(SocialSyncService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private scheduler: ScheduledTaskService,
  ) {}

  /**
   * Sync a single social account.
   *
   * The `id` is a `CreatorSocialAccount.id`, passed as the task payload.
   */
  async syncAccount(socialAccountId: string): Promise<void> {
    const account = await this.prisma.creatorSocialAccount.findUnique({
      where: { id: socialAccountId },
      select: {
        id: true,
        userId: true,
        platform: true,
        externalId: true,
        status: true,
        accessTokenEnc: true,
        refreshTokenEnc: true,
        tokenExpiresAt: true,
      },
    });

    if (!account) {
      this.log.warn(`Social account ${socialAccountId} not found, skipping sync`);
      return;
    }

    // Only sync connected accounts
    if (account.status !== SocialAccountStatus.CONNECTED) {
      this.log.debug(`Account ${socialAccountId} is ${account.status}, skipping`);
      return;
    }

    const provider = SOCIAL_PROVIDERS.get(account.platform);
    if (!provider) {
      this.log.warn(`No provider for ${account.platform}, skipping`);
      return;
    }

    if (!account.accessTokenEnc) {
      this.log.warn(`Account ${socialAccountId} has no access token, marking TOKEN_EXPIRED`);
      await this.markTokenExpired(socialAccountId, 'No access token stored');
      return;
    }

    const key = this.encryptionKey();
    let accessToken: string;

    try {
      accessToken = decryptSecret(account.accessTokenEnc, key);
    } catch {
      this.log.error(`Failed to decrypt access token for ${socialAccountId}`);
      await this.markTokenExpired(socialAccountId, 'Decryption failed');
      return;
    }

    // Refresh if token is expired or about to expire (within 5 minutes)
    const fiveMinutes = 5 * 60 * 1000;
    if (
      account.tokenExpiresAt &&
      account.tokenExpiresAt.getTime() < Date.now() + fiveMinutes
    ) {
      if (!account.refreshTokenEnc) {
        await this.markTokenExpired(socialAccountId, 'No refresh token');
        return;
      }

      let refreshToken: string;
      try {
        refreshToken = decryptSecret(account.refreshTokenEnc, key);
      } catch {
        await this.markTokenExpired(socialAccountId, 'Refresh token decryption failed');
        return;
      }

      const refreshed = await provider.refreshAccessToken(refreshToken);
      if (!refreshed) {
        await this.markTokenExpired(socialAccountId, 'Refresh token rejected by provider');
        return;
      }

      accessToken = refreshed.accessToken;

      // Store the new access token
      await this.prisma.creatorSocialAccount.update({
        where: { id: socialAccountId },
        data: {
          accessTokenEnc: encryptSecret(refreshed.accessToken, key),
          tokenExpiresAt: refreshed.expiresAt,
        },
      });
    }

    // Fetch metrics
    try {
      const metrics = await provider.getAudienceMetrics(accessToken, account.externalId);

      // Write snapshot
      await this.prisma.audienceSnapshot.create({
        data: {
          socialAccountId,
          followers: metrics.followers,
          following: metrics.following,
          mediaCount: metrics.mediaCount,
          totalViews: metrics.totalViews,
          source: 'PLATFORM_API',
        },
      });

      // Mark success
      await this.prisma.creatorSocialAccount.update({
        where: { id: socialAccountId },
        data: {
          lastSyncedAt: new Date(),
          lastSyncError: null,
        },
      });

      this.log.log(
        `Synced ${account.platform} account ${socialAccountId}: ${metrics.followers} followers`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.log.error(`Audience sync failed for ${socialAccountId}: ${message}`);

      await this.prisma.creatorSocialAccount.update({
        where: { id: socialAccountId },
        data: { lastSyncError: message },
      });

      // Rethrow so the scheduler records the failure and retries
      throw err;
    }

    // Schedule next sync in 24h
    await this.scheduler.schedule({
      kind: 'audience-sync' as any,
      idempotencyKey: `audience-sync:${socialAccountId}`,
      runAt: new Date(Date.now() + SYNC_INTERVAL_MS),
      payload: { id: socialAccountId },
    });
  }

  private async markTokenExpired(socialAccountId: string, reason: string) {
    this.log.warn(`Marking ${socialAccountId} as TOKEN_EXPIRED: ${reason}`);
    await this.prisma.creatorSocialAccount.update({
      where: { id: socialAccountId },
      data: {
        status: SocialAccountStatus.TOKEN_EXPIRED,
        accessTokenEnc: null,
        refreshTokenEnc: null,
        tokenExpiresAt: null,
        lastSyncError: reason,
      },
    });
  }

  private encryptionKey(): string {
    const key = this.config.get<string>('SOCIAL_ENCRYPTION_KEY');
    if (!key) {
      throw new Error('SOCIAL_ENCRYPTION_KEY is not configured');
    }
    return key;
  }
}
