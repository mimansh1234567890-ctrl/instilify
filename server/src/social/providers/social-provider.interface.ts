import { ContentPlatform } from '@prisma/client';

/**
 * What a social platform must supply.
 *
 * Every method a platform could not support returns null rather than throwing,
 * because a provider that cannot revoke tokens is still useful for reading
 * audience data — and the caller decides what missing capability means rather
 * than the provider deciding for it.
 */
export interface SocialProvider {
  readonly platform: ContentPlatform;

  /**
   * The OAuth URL to redirect the creator to.
   *
   * `state` is an opaque string the caller has already signed; the provider
   * must pass it through to the callback unchanged.
   */
  getAuthUrl(state: string, redirectUri: string): string;

  /**
   * Exchange the authorization code for tokens.
   *
   * Returns the provider's account information and the tokens needed for
   * ongoing access. The caller encrypts tokens before storage — the provider
   * returns them in the clear.
   */
  exchangeCode(
    code: string,
    redirectUri: string,
  ): Promise<{
    externalId: string;
    username: string;
    avatarUrl: string | null;
    accessToken: string;
    refreshToken: string | null;
    expiresAt: Date | null;
  }>;

  /**
   * Refresh an expired access token.
   *
   * Returns null if the refresh token is itself invalid/expired — the caller
   * must then mark the connection as TOKEN_EXPIRED.
   */
  refreshAccessToken(
    refreshToken: string,
  ): Promise<{ accessToken: string; expiresAt: Date | null } | null>;

  /**
   * Fetch the current audience metrics for an account.
   *
   * `accessToken` is the decrypted token — never stored or logged by this
   * method.
   */
  getAudienceMetrics(
    accessToken: string,
    externalId: string,
  ): Promise<{
    followers: number;
    following: number;
    mediaCount: number;
    totalViews: bigint;
  }>;

  /**
   * Revoke access on the provider side. Returns false if revocation is not
   * supported by this provider.
   */
  revokeToken(accessToken: string): Promise<boolean>;
}

/** Provider registry key. */
export const SOCIAL_PROVIDERS = new Map<ContentPlatform, SocialProvider>();

export function registerProvider(provider: SocialProvider): void {
  SOCIAL_PROVIDERS.set(provider.platform, provider);
}
