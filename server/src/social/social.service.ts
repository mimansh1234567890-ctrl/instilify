import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContentPlatform, SocialAccountStatus } from '@prisma/client';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

import { PrismaService } from '../common/prisma.service';
import { encryptSecret, decryptSecret } from '../auth/secret-crypto';
import { ScheduledTaskService } from '../scheduler/scheduled-task.service';
import { SOCIAL_PROVIDERS } from './providers/social-provider.interface';

/**
 * OAuth state is HMAC-signed so a forged or expired callback cannot attach
 * someone else's social account to a user.
 *
 * Format: `userId:platform:nonce:expiresAt:signature`
 */
const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/** Fields never returned to the frontend. */
const SAFE_SELECT = {
  id: true,
  userId: true,
  platform: true,
  externalId: true,
  username: true,
  avatarUrl: true,
  status: true,
  connectedAt: true,
  lastSyncedAt: true,
  lastSyncError: true,
  createdAt: true,
  updatedAt: true,
  // Explicitly excluded: accessTokenEnc, refreshTokenEnc, tokenExpiresAt
} as const;

@Injectable()
export class SocialService {
  private readonly log = new Logger(SocialService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private scheduler: ScheduledTaskService,
  ) {}

  // ── Encryption key ─────────────────────────────────────────────────

  private encryptionKey(): string {
    const key = this.config.get<string>('SOCIAL_ENCRYPTION_KEY');
    if (!key) {
      /*
       * A plain Error here became "Something went wrong on our end" with a 500,
       * which is what every unexpected fault looks like — so a server missing
       * one configuration value was indistinguishable from a bug, both in the
       * logs and on the creator's screen. Measured: pressing Connect in the
       * browser produced exactly that, with no way to tell what was wrong.
       *
       * `validateEnv` requires this key in production, so reaching here means a
       * development or preview server. Saying so names the variable, never its
       * value.
       */
      throw new ServiceUnavailableException(
        'Social connections are not configured on this server (SOCIAL_ENCRYPTION_KEY is unset)',
      );
    }
    return key;
  }

  // ── OAuth State ────────────────────────────────────────────────────

  /**
   * Generates a signed, expiring OAuth state token.
   *
   * Bound to the authenticated user so a callback cannot attach someone
   * else's account.
   */
  generateState(userId: string, platform: ContentPlatform): string {
    const nonce = randomBytes(16).toString('hex');
    const expiresAt = Date.now() + STATE_TTL_MS;
    const payload = `${userId}:${platform}:${nonce}:${expiresAt}`;
    const signature = this.sign(payload);
    return `${payload}:${signature}`;
  }

  /**
   * Validates and parses a signed state token.
   *
   * Returns the userId and platform, or throws.
   */
  validateState(state: string): { userId: string; platform: ContentPlatform } {
    const parts = state.split(':');
    if (parts.length !== 5) throw new BadRequestException('Invalid OAuth state');

    const [userId, platform, , expiresAtStr, signature] = parts;
    const payload = parts.slice(0, 4).join(':');

    // Timing-safe comparison
    const expected = this.sign(payload);
    const sigBuf = Buffer.from(signature, 'hex');
    const expBuf = Buffer.from(expected, 'hex');
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new BadRequestException('Invalid OAuth state signature');
    }

    const expiresAt = parseInt(expiresAtStr, 10);
    if (Date.now() > expiresAt) {
      throw new BadRequestException('OAuth state expired');
    }

    if (!Object.values(ContentPlatform).includes(platform as ContentPlatform)) {
      throw new BadRequestException('Invalid platform in state');
    }

    return { userId, platform: platform as ContentPlatform };
  }

  private sign(payload: string): string {
    const secret = this.config.get<string>('JWT_SECRET', '');
    return createHmac('sha256', secret).update(payload).digest('hex');
  }

  // ── Connect ────────────────────────────────────────────────────────

  /**
   * Generate the OAuth URL for a platform.
   */
  getConnectUrl(userId: string, platform: ContentPlatform, redirectUri: string): string {
    const provider = SOCIAL_PROVIDERS.get(platform);
    if (!provider) throw new BadRequestException(`Platform ${platform} is not supported`);

    const state = this.generateState(userId, platform);
    return provider.getAuthUrl(state, redirectUri);
  }

  /**
   * Handle the OAuth callback.
   *
   * Validates state, exchanges the code for tokens, encrypts them, and
   * creates or updates the social account. Schedules an initial sync.
   */
  async handleCallback(
    authenticatedUserId: string,
    state: string,
    code: string,
    redirectUri: string,
  ) {
    const { userId, platform } = this.validateState(state);

    // The callback must be for the authenticated user
    if (userId !== authenticatedUserId) {
      throw new ForbiddenException('OAuth state does not match authenticated user');
    }

    const provider = SOCIAL_PROVIDERS.get(platform);
    if (!provider) throw new BadRequestException(`Platform ${platform} is not supported`);

    const result = await provider.exchangeCode(code, redirectUri);
    const key = this.encryptionKey();

    const data = {
      platform,
      externalId: result.externalId,
      username: result.username,
      avatarUrl: result.avatarUrl,
      accessTokenEnc: encryptSecret(result.accessToken, key),
      refreshTokenEnc: result.refreshToken
        ? encryptSecret(result.refreshToken, key)
        : null,
      tokenExpiresAt: result.expiresAt,
      status: SocialAccountStatus.CONNECTED,
      connectedAt: new Date(),
      lastSyncError: null,
    };

    const account = await this.prisma.creatorSocialAccount.upsert({
      where: { userId_platform: { userId, platform } },
      create: { userId, ...data },
      update: data,
      select: SAFE_SELECT,
    });

    // Schedule an immediate audience sync
    await this.scheduler.schedule({
      kind: 'audience-sync' as any,
      idempotencyKey: `audience-sync:${account.id}`,
      runAt: new Date(),
      payload: { id: account.id },
    });

    return account;
  }

  /**
   * A development shortcut that connects an account without an OAuth round trip.
   *
   * Two things were wrong with it, and both reached production.
   *
   * It wrote an AudienceSnapshot with `Math.random()` followers, media count
   * and views. `AudienceSnapshot.source` defaults to PLATFORM_API, so those
   * numbers were recorded as having come from the platform's own API — and
   * that snapshot is the *verified* audience signal: `collectBadgeStats` reads
   * the newest snapshot of each connected account precisely because it is the
   * figure a creator cannot type in. A random 10,000-60,000 always cleared
   * "Ten Thousand Strong — reach 10,000 followers across connected accounts".
   * Now it creates the connection and no audience data at all, which is the
   * truth: nothing has been fetched from anywhere.
   *
   * And the route carried only JwtAuthGuard, so any signed-in creator could
   * call it wherever the server ran. It is a development affordance and now
   * says so by not existing anywhere else.
   */
  async simulateConnect(userId: string, platform: ContentPlatform) {
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new NotFoundException('Not found');
    }
    const key = this.encryptionKey();
    const token = encryptSecret('simulated_token', key);
    const refresh = encryptSecret('simulated_refresh', key);

    const account = await this.prisma.creatorSocialAccount.upsert({
      where: { userId_platform: { userId, platform } },
      create: {
        userId,
        platform,
        externalId: `sim_${Date.now()}`,
        username: `@creator_${platform.toLowerCase()}`,
        accessTokenEnc: token,
        refreshTokenEnc: refresh,
        tokenExpiresAt: new Date(Date.now() + 86400000),
        status: SocialAccountStatus.CONNECTED,
        connectedAt: new Date(),
        lastSyncedAt: new Date(),
      },
      update: {
        status: SocialAccountStatus.CONNECTED,
        accessTokenEnc: token,
        refreshTokenEnc: refresh,
        tokenExpiresAt: new Date(Date.now() + 86400000),
        connectedAt: new Date(),
        lastSyncedAt: new Date(),
      }
    });

    return this.prisma.creatorSocialAccount.findUnique({
      where: { id: account.id },
      select: SAFE_SELECT,
    });
  }

  // ── List ───────────────────────────────────────────────────────────

  /**
   * List the authenticated user's connected social accounts.
   *
   * Tokens are never included. The latest snapshot is included for display.
   */
  async listAccounts(userId: string) {
    return this.prisma.creatorSocialAccount.findMany({
      where: { userId, status: { not: SocialAccountStatus.DISCONNECTED } },
      select: {
        ...SAFE_SELECT,
        snapshots: {
          orderBy: { fetchedAt: 'desc' },
          take: 1,
          select: {
            followers: true,
            following: true,
            mediaCount: true,
            totalViews: true,
            fetchedAt: true,
          },
        },
      },
      orderBy: { connectedAt: 'desc' },
    });
  }

  // ── Disconnect ─────────────────────────────────────────────────────

  /**
   * Disconnect a social account.
   *
   * Clears tokens, marks as DISCONNECTED, attempts provider-side revocation.
   * Does NOT delete snapshots — they are historical evidence a brand may
   * have relied on.
   */
  async disconnect(userId: string, accountId: string) {
    const account = await this.prisma.creatorSocialAccount.findUnique({
      where: { id: accountId },
      select: { userId: true, platform: true, accessTokenEnc: true },
    });
    if (!account) throw new NotFoundException('Social account not found');
    if (account.userId !== userId) throw new ForbiddenException('Not your account');

    // Best-effort provider-side revocation
    if (account.accessTokenEnc) {
      try {
        const provider = SOCIAL_PROVIDERS.get(account.platform);
        if (provider) {
          const token = decryptSecret(account.accessTokenEnc, this.encryptionKey());
          await provider.revokeToken(token);
        }
      } catch (err) {
        // Revocation failure is not a reason to keep credentials around
        this.log.warn(`Provider revocation failed for ${accountId}`);
      }
    }

    return this.prisma.creatorSocialAccount.update({
      where: { id: accountId },
      data: {
        accessTokenEnc: null,
        refreshTokenEnc: null,
        tokenExpiresAt: null,
        status: SocialAccountStatus.DISCONNECTED,
      },
      select: SAFE_SELECT,
    });
  }

  // ── Trigger Sync ───────────────────────────────────────────────────

  /**
   * Manually trigger a re-sync for an account the user owns.
   */
  async triggerSync(userId: string, accountId: string) {
    const account = await this.prisma.creatorSocialAccount.findUnique({
      where: { id: accountId },
      select: { userId: true, status: true },
    });
    if (!account) throw new NotFoundException('Social account not found');
    if (account.userId !== userId) throw new ForbiddenException('Not your account');
    if (account.status !== SocialAccountStatus.CONNECTED) {
      throw new BadRequestException('Account is not connected — reconnect first');
    }

    await this.scheduler.schedule({
      kind: 'audience-sync' as any,
      idempotencyKey: `audience-sync:${accountId}:manual:${Date.now()}`,
      runAt: new Date(),
      payload: { id: accountId },
    });

    return { scheduled: true };
  }

  // ── For Discovery (read-only) ──────────────────────────────────────

  /**
   * Get the latest verified audience snapshot for a creator.
   *
   * Used by discovery and creator cards. Returns null if the creator has
   * no connected accounts or no successful sync.
   */
  async getLatestSnapshots(userId: string) {
    const accounts = await this.prisma.creatorSocialAccount.findMany({
      where: {
        userId,
        status: SocialAccountStatus.CONNECTED,
      },
      select: {
        platform: true,
        username: true,
        lastSyncedAt: true,
        snapshots: {
          orderBy: { fetchedAt: 'desc' },
          take: 1,
          select: {
            followers: true,
            following: true,
            mediaCount: true,
            totalViews: true,
            fetchedAt: true,
            source: true,
          },
        },
      },
    });

    return accounts
      .filter((a) => a.snapshots.length > 0)
      .map((a) => ({
        platform: a.platform,
        username: a.username,
        lastSyncedAt: a.lastSyncedAt,
        ...a.snapshots[0],
      }));
  }
}
