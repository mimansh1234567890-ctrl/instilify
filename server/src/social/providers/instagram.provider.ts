import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContentPlatform } from '@prisma/client';
import type { SocialProvider } from './social-provider.interface';

/**
 * Instagram Graph API provider.
 *
 * Uses Facebook Login for Business to get an access token, then queries the
 * Instagram Graph API for the creator's IG account connected to a Facebook Page.
 * Returns follower count, media count.
 *
 * **BLOCKED until the owner registers a Meta App, adds Instagram Graph API,
 * and provides INSTAGRAM_CLIENT_ID + INSTAGRAM_CLIENT_SECRET.**
 */
@Injectable()
export class InstagramProvider implements SocialProvider {
  readonly platform = ContentPlatform.INSTAGRAM;
  private readonly log = new Logger(InstagramProvider.name);

  private clientId: string;
  private clientSecret: string;

  constructor(private config: ConfigService) {
    this.clientId = config.get<string>('INSTAGRAM_CLIENT_ID', '');
    this.clientSecret = config.get<string>('INSTAGRAM_CLIENT_SECRET', '');
  }

  getAuthUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'instagram_basic,instagram_manage_insights,pages_show_list',
      state,
    });
    return `https://www.facebook.com/v18.0/dialog/oauth?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string) {
    const res = await fetch(`https://graph.facebook.com/v18.0/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: redirectUri,
        code,
      }),
    });

    if (!res.ok) {
      this.log.error(`Instagram token exchange failed: ${res.status}`);
      throw new Error(`Instagram token exchange failed: ${res.status}`);
    }

    const tokens = (await res.json()) as { access_token: string };

    // To get a long-lived token:
    const longLivedRes = await fetch(
      `https://graph.facebook.com/v18.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${this.clientId}&client_secret=${this.clientSecret}&fb_exchange_token=${tokens.access_token}`
    );
    const longLivedTokens = await longLivedRes.json();
    const finalToken = longLivedTokens.access_token || tokens.access_token;
    const expiresIn = longLivedTokens.expires_in || 5184000; // 60 days default for long lived

    // Get the IG account ID linked to their FB page
    const meRes = await fetch(`https://graph.facebook.com/v18.0/me/accounts?fields=instagram_business_account{id,username,profile_picture_url}&access_token=${finalToken}`);
    const meData = await meRes.json();
    
    // Find the first page with an IG account attached
    const pageWithIg = meData.data?.find((p: any) => p.instagram_business_account);
    if (!pageWithIg) {
      throw new Error('No Instagram Business Account linked to this Facebook login');
    }
    
    const igAccount = pageWithIg.instagram_business_account;

    return {
      externalId: igAccount.id,
      username: igAccount.username,
      avatarUrl: igAccount.profile_picture_url || null,
      accessToken: finalToken,
      refreshToken: null, // Meta Graph API doesn't use refresh tokens, it uses long-lived tokens that we renew
      expiresAt: new Date(Date.now() + expiresIn * 1000),
    };
  }

  async refreshAccessToken(refreshToken: string) {
    // Meta doesn't use refresh tokens, we'd renew the long lived token.
    // However, SocialProvider interface passes 'refreshToken'.
    // If we only have the access token stored as refresh token conceptually, or we can just fail and require re-auth.
    return null;
  }

  async getAudienceMetrics(accessToken: string, externalId: string) {
    const res = await fetch(`https://graph.facebook.com/v18.0/${externalId}?fields=followers_count,media_count&access_token=${accessToken}`);
    if (!res.ok) {
      this.log.error(`Instagram metrics fetch failed: ${res.status}`);
      throw new Error(`Instagram metrics fetch failed: ${res.status}`);
    }
    const data = await res.json();
    return {
      followers: data.followers_count || 0,
      following: 0,
      mediaCount: data.media_count || 0,
      totalViews: 0n, // Instagram Graph API does not provide total account views easily
    };
  }

  async revokeToken(accessToken: string): Promise<boolean> {
    const res = await fetch(`https://graph.facebook.com/v18.0/me/permissions?access_token=${accessToken}`, {
      method: 'DELETE',
    });
    return res.ok;
  }
}
