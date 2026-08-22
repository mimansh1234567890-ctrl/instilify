import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContentPlatform } from '@prisma/client';
import type { SocialProvider } from './social-provider.interface';

/**
 * TikTok Login Kit OAuth 2.0 provider.
 *
 * Uses the TikTok API to fetch basic user profile and follower metrics.
 * 
 * **BLOCKED until the owner registers a TikTok Developer App,
 * and provides TIKTOK_CLIENT_KEY + TIKTOK_CLIENT_SECRET.**
 */
@Injectable()
export class TikTokProvider implements SocialProvider {
  readonly platform = ContentPlatform.TIKTOK;
  private readonly log = new Logger(TikTokProvider.name);

  private clientKey: string;
  private clientSecret: string;

  constructor(private config: ConfigService) {
    this.clientKey = config.get<string>('TIKTOK_CLIENT_KEY', '');
    this.clientSecret = config.get<string>('TIKTOK_CLIENT_SECRET', '');
  }

  getAuthUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({
      client_key: this.clientKey,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'user.info.basic,video.list',
      state,
    });
    return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string) {
    const res = await fetch(`https://open.tiktokapis.com/v2/oauth/token/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: this.clientKey,
        client_secret: this.clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }),
    });

    if (!res.ok) {
      this.log.error(`TikTok token exchange failed: ${res.status}`);
      throw new Error(`TikTok token exchange failed: ${res.status}`);
    }

    const data = await res.json();
    const tokens = data.data;

    if (!tokens?.access_token) {
      throw new Error('TikTok did not return an access token');
    }

    // Fetch the user's profile to get their externalId (open_id) and username
    const profileRes = await fetch(`https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const profileData = await profileRes.json();
    const user = profileData.data?.user;

    if (!user) {
      throw new Error('Could not fetch TikTok user profile');
    }

    return {
      externalId: user.open_id,
      username: user.display_name || 'TikTok User',
      avatarUrl: user.avatar_url || null,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || null,
      expiresAt: tokens.expires_in
        ? new Date(Date.now() + tokens.expires_in * 1000)
        : null,
    };
  }

  async refreshAccessToken(refreshToken: string) {
    const res = await fetch(`https://open.tiktokapis.com/v2/oauth/token/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: this.clientKey,
        client_secret: this.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    });

    if (!res.ok) {
      this.log.warn(`TikTok token refresh failed: ${res.status}`);
      return null;
    }

    const data = await res.json();
    if (!data.data?.access_token) return null;

    return {
      accessToken: data.data.access_token,
      expiresAt: data.data.expires_in ? new Date(Date.now() + data.data.expires_in * 1000) : null,
    };
  }

  async getAudienceMetrics(accessToken: string, externalId: string) {
    // Note: The basic TikTok API limits some follower counts for privacy/scopes, but assuming we have it:
    const res = await fetch(`https://open.tiktokapis.com/v2/user/info/?fields=follower_count,following_count,likes_count,video_count`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    
    if (!res.ok) {
      this.log.error(`TikTok metrics fetch failed: ${res.status}`);
      throw new Error(`TikTok metrics fetch failed: ${res.status}`);
    }

    const data = await res.json();
    const stats = data.data?.user || {};

    return {
      followers: stats.follower_count || 0,
      following: stats.following_count || 0,
      mediaCount: stats.video_count || 0,
      totalViews: BigInt(stats.likes_count || 0), // Likes proxy for view success on TikTok API
    };
  }

  async revokeToken(accessToken: string): Promise<boolean> {
    const res = await fetch(`https://open.tiktokapis.com/v2/oauth/revoke/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: this.clientKey,
        client_secret: this.clientSecret,
        token: accessToken,
      }),
    });
    return res.ok;
  }
}
