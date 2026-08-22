import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContentPlatform } from '@prisma/client';
import type { SocialProvider } from './social-provider.interface';

/**
 * LinkedIn OAuth 2.0 provider.
 *
 * Uses the LinkedIn API to fetch basic user profile and follower metrics.
 * 
 * **BLOCKED until the owner registers a LinkedIn Developer App,
 * and provides LINKEDIN_CLIENT_ID + LINKEDIN_CLIENT_SECRET.**
 */
@Injectable()
export class LinkedInProvider implements SocialProvider {
  readonly platform = ContentPlatform.LINKEDIN;
  private readonly log = new Logger(LinkedInProvider.name);

  private clientId: string;
  private clientSecret: string;

  constructor(private config: ConfigService) {
    this.clientId = config.get<string>('LINKEDIN_CLIENT_ID', '');
    this.clientSecret = config.get<string>('LINKEDIN_CLIENT_SECRET', '');
  }

  getAuthUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: redirectUri,
      state,
      scope: 'openid profile email', // Needed for sign-in and basic profile
    });
    return `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string) {
    const res = await fetch(`https://www.linkedin.com/oauth/v2/accessToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: this.clientId,
        client_secret: this.clientSecret,
      }),
    });

    if (!res.ok) {
      this.log.error(`LinkedIn token exchange failed: ${res.status}`);
      throw new Error(`LinkedIn token exchange failed: ${res.status}`);
    }

    const tokens = await res.json();

    // Fetch the user's profile to get their externalId (sub) and username
    const profileRes = await fetch(`https://api.linkedin.com/v2/userinfo`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    
    if (!profileRes.ok) {
      throw new Error(`Could not fetch LinkedIn user profile: ${profileRes.status}`);
    }

    const profileData = await profileRes.json();

    return {
      externalId: profileData.sub,
      username: profileData.name || 'LinkedIn User',
      avatarUrl: profileData.picture || null,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || null,
      expiresAt: tokens.expires_in
        ? new Date(Date.now() + tokens.expires_in * 1000)
        : null,
    };
  }

  async refreshAccessToken(refreshToken: string) {
    const res = await fetch(`https://www.linkedin.com/oauth/v2/accessToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: this.clientId,
        client_secret: this.clientSecret,
      }),
    });

    if (!res.ok) {
      this.log.warn(`LinkedIn token refresh failed: ${res.status}`);
      return null;
    }

    const tokens = await res.json();
    return {
      accessToken: tokens.access_token,
      expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
    };
  }

  async getAudienceMetrics(accessToken: string, externalId: string) {
    // Basic LinkedIn API does not readily expose follower counts without the Community Management API product
    // We mock returning 0 or minimal data since it's restricted, or if approved, we'd hit the networkStats endpoint.
    return {
      followers: 0,
      following: 0,
      mediaCount: 0,
      totalViews: 0n,
    };
  }

  async revokeToken(accessToken: string): Promise<boolean> {
    // LinkedIn doesn't have a standard token revocation endpoint
    return true; 
  }
}
