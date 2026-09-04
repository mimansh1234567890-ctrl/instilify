import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContentPlatform } from '@prisma/client';
import type { SocialProvider } from './social-provider.interface';

/**
 * YouTube Data API v3 provider.
 *
 * Uses standard Google OAuth 2.0 with the `youtube.readonly` scope.
 * Returns subscriber count, video count, and total view count.
 *
 * Rate limit: 10,000 units/day. A channel.list call with `statistics,snippet`
 * costs ~5 units, so ~2,000 syncs/day before quota concerns.
 *
 * **BLOCKED until the owner enables YouTube Data API v3 on their Google Cloud
 * project and provides GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET.**
 */
@Injectable()
export class YouTubeProvider implements SocialProvider {
  readonly platform = ContentPlatform.YOUTUBE;
  private readonly log = new Logger(YouTubeProvider.name);

  private clientId: string;
  private clientSecret: string;

  constructor(private config: ConfigService) {
    this.clientId = config.get<string>('GOOGLE_CLIENT_ID', '');
    this.clientSecret = config.get<string>('GOOGLE_CLIENT_SECRET', '');
  }

  getAuthUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.readonly',
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!res.ok) {
      /*
        * The body was read and discarded, so a failed exchange logged a status
        * and nothing about why — `invalid_grant` and `redirect_uri_mismatch`
        * looked identical. Truncated because this is an error path and the
        * response is Google's, not ours; the client secret was in the request
        * and is not echoed back.
        */
      const body = (await res.text()).slice(0, 300);
      this.log.error(`YouTube token exchange failed: ${res.status} ${body}`);
      throw new Error(`YouTube token exchange failed: ${res.status}`);
    }

    const tokens = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    // Fetch the channel info
    const channel = await this.fetchChannel(tokens.access_token);

    return {
      externalId: channel.id,
      username: channel.title,
      avatarUrl: channel.thumbnailUrl,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt: tokens.expires_in
        ? new Date(Date.now() + tokens.expires_in * 1000)
        : null,
    };
  }

  async refreshAccessToken(refreshToken: string) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: this.clientId,
        client_secret: this.clientSecret,
        grant_type: 'refresh_token',
      }),
    });

    if (!res.ok) {
      this.log.warn(`YouTube token refresh failed: ${res.status}`);
      return null;
    }

    const data = (await res.json()) as {
      access_token: string;
      expires_in?: number;
    };

    return {
      accessToken: data.access_token,
      expiresAt: data.expires_in
        ? new Date(Date.now() + data.expires_in * 1000)
        : null,
    };
  }

  async getAudienceMetrics(accessToken: string, externalId: string) {
    const url = new URL('https://www.googleapis.com/youtube/v3/channels');
    url.searchParams.set('part', 'statistics');
    url.searchParams.set('id', externalId);

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) {
      throw new Error(`YouTube channel stats failed: ${res.status}`);
    }

    const data = (await res.json()) as {
      items?: Array<{
        statistics: {
          subscriberCount?: string;
          videoCount?: string;
          viewCount?: string;
          hiddenSubscriberCount?: boolean;
        };
      }>;
    };

    const stats = data.items?.[0]?.statistics;
    if (!stats) {
      throw new Error('YouTube channel not found or no statistics returned');
    }

    return {
      followers: stats.hiddenSubscriberCount
        ? 0
        : parseInt(stats.subscriberCount ?? '0', 10),
      following: 0, // YouTube does not have a "following" concept
      mediaCount: parseInt(stats.videoCount ?? '0', 10),
      totalViews: BigInt(stats.viewCount ?? '0'),
    };
  }

  async revokeToken(accessToken: string): Promise<boolean> {
    const res = await fetch(
      `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(accessToken)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
    );
    return res.ok;
  }

  private async fetchChannel(accessToken: string) {
    const url = new URL('https://www.googleapis.com/youtube/v3/channels');
    url.searchParams.set('part', 'snippet');
    url.searchParams.set('mine', 'true');

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) {
      throw new Error(`YouTube channel fetch failed: ${res.status}`);
    }

    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        snippet: { title: string; thumbnails?: { default?: { url: string } } };
      }>;
    };

    const item = data.items?.[0];
    if (!item) throw new Error('No YouTube channel found for this account');

    return {
      id: item.id,
      title: item.snippet.title,
      thumbnailUrl: item.snippet.thumbnails?.default?.url ?? null,
    };
  }
}
