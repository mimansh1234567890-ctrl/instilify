import { Module, OnModuleInit } from '@nestjs/common';

import { SocialController } from './social.controller';
import { SocialService } from './social.service';
import { SocialSyncService } from './social-sync.service';
import { YouTubeProvider } from './providers/youtube.provider';
import { InstagramProvider } from './providers/instagram.provider';
import { TikTokProvider } from './providers/tiktok.provider';
import { TwitterProvider } from './providers/twitter.provider';
import { LinkedInProvider } from './providers/linkedin.provider';
import { registerProvider } from './providers/social-provider.interface';

/**
 * Verified audience data.
 *
 * Connects creator accounts to social platform APIs, syncs audience metrics,
 * and stores encrypted OAuth tokens. Supports YouTube, Instagram, TikTok, Twitter/X, and LinkedIn.
 */
@Module({
  controllers: [SocialController],
  providers: [
    SocialService, 
    SocialSyncService, 
    YouTubeProvider,
    InstagramProvider,
    TikTokProvider,
    TwitterProvider,
    LinkedInProvider,
  ],
  exports: [SocialService, SocialSyncService],
})
export class SocialModule implements OnModuleInit {
  constructor(
    private youtube: YouTubeProvider,
    private instagram: InstagramProvider,
    private tiktok: TikTokProvider,
    private twitter: TwitterProvider,
    private linkedin: LinkedInProvider,
  ) {}

  onModuleInit() {
    registerProvider(this.youtube);
    registerProvider(this.instagram);
    registerProvider(this.tiktok);
    registerProvider(this.twitter);
    registerProvider(this.linkedin);
  }
}
