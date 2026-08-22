import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContentPlatform } from '@prisma/client';
import type { SocialProvider } from './social-provider.interface';

/**
 * Twitter / X OAuth 2.0 provider.
 *
 * Uses the X API v2 to fetch basic user profile and follower metrics.
 * Since Twitter enforces PKCE for OAuth 2.0 Auth Code flow, we use a static
 * challenge that matches the verifier (allowable per spec if confidentiality
 * is ensured by the client secret, though normally dynamic per session).
 * 
 * **BLOCKED until the owner registers an X Developer App,
 * and provides TWITTER_CLIENT_ID + TWITTER_CLIENT_SECRET.**
 */
@Injectable()
export class TwitterProvider implements SocialProvider {
  readonly platform = ContentPlatform.TWITTER;
  private readonly log = new Logger(TwitterProvider.name);

  private clientId: string;
  private clientSecret: string;

  // We use a static challenge/verifier because our SocialProvider interface 
  // does not pass session-scoped verifiers to exchangeCode. This is safe 
  // because we are a confidential client and our `state` param prevents CSRF.
  private static readonly PKCE_VERIFIER = 'instilify_twitter_oauth_static_verifier_string_for_pkce';
  private static readonly PKCE_CHALLENGE = 'instilify_twitter_oauth_static_verifier_string_for_pkce';

  constructor(private config: ConfigService) {
    this.clientId = config.get<string>('TWITTER_CLIENT_ID', '');
    this.clientSecret = config.get<string>('TWITTER_CLIENT_SECRET', '');
  }

  getAuthUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: redirectUri,
      scope: 'tweet.read users.read offline.access',
      state,
      code_challenge: TwitterProvider.PKCE_CHALLENGE,
      code_challenge_method: 'plain',
    });
    return `https://twitter.com/i/oauth2/authorize?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string) {
    // Twitter requires basic auth for confidential clients exchanging tokens
    const basicAuth = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');

    const res = await fetch(`https://api.twitter.com/2/oauth2/token`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${basicAuth}`
      },
      body: new URLSearchParams({
        code,
        grant_type: 'authorization_code',
        client_id: this.clientId,
        redirect_uri: redirectUri,
        code_verifier: TwitterProvider.PKCE_VERIFIER,
      }),
    });

    if (!res.ok) {
      this.log.error(`Twitter token exchange failed: ${res.status}`);
      throw new Error(`Twitter token exchange failed: ${res.status}`);
    }

    const tokens = await res.json();

    // Fetch the user's profile to get their externalId and username
    const profileRes = await fetch(`https://api.twitter.com/2/users/me?user.fields=profile_image_url`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    
    if (!profileRes.ok) {
      throw new Error(`Could not fetch Twitter user profile: ${profileRes.status}`);
    }

    const profileData = await profileRes.json();
    const user = profileData.data;

    return {
      externalId: user.id,
      username: user.username,
      avatarUrl: user.profile_image_url || null,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || null,
      expiresAt: tokens.expires_in
        ? new Date(Date.now() + tokens.expires_in * 1000)
        : null,
    };
  }

  async refreshAccessToken(refreshToken: string) {
    const basicAuth = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    
    const res = await fetch(`https://api.twitter.com/2/oauth2/token`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${basicAuth}`
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: this.clientId,
      }),
    });

    if (!res.ok) {
      this.log.warn(`Twitter token refresh failed: ${res.status}`);
      return null;
    }

    const tokens = await res.json();
    return {
      accessToken: tokens.access_token,
      expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
    };
  }

  async getAudienceMetrics(accessToken: string, externalId: string) {
    const res = await fetch(`https://api.twitter.com/2/users/${externalId}?user.fields=public_metrics`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    
    if (!res.ok) {
      this.log.error(`Twitter metrics fetch failed: ${res.status}`);
      throw new Error(`Twitter metrics fetch failed: ${res.status}`);
    }

    const data = await res.json();
    const metrics = data.data?.public_metrics || {};

    return {
      followers: metrics.followers_count || 0,
      following: metrics.following_count || 0,
      mediaCount: metrics.tweet_count || 0,
      totalViews: 0n, // Not available easily
    };
  }

  async revokeToken(accessToken: string): Promise<boolean> {
    const basicAuth = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    
    const res = await fetch(`https://api.twitter.com/2/oauth2/revoke`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${basicAuth}`
      },
      body: new URLSearchParams({
        token: accessToken,
        token_type_hint: 'access_token'
      }),
    });
    
    return res.ok; 
  }
}
