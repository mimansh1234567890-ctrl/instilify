import { Module, OnModuleInit } from '@nestjs/common';

import { SocialController } from './social.controller';
import { SocialService } from './social.service';
import { SocialSyncService } from './social-sync.service';
import { YouTubeProvider } from './providers/youtube.provider';
import { registerProvider } from './providers/social-provider.interface';

/**
 * Verified audience data.
 *
 * Connects creator accounts to social platform APIs, syncs audience metrics,
 * and stores encrypted OAuth tokens. Currently supports YouTube; the
 * `SocialProvider` interface makes adding Instagram/TikTok a single file.
 */
@Module({
  controllers: [SocialController],
  providers: [SocialService, SocialSyncService, YouTubeProvider],
  exports: [SocialService, SocialSyncService],
})
export class SocialModule implements OnModuleInit {
  constructor(private youtube: YouTubeProvider) {}

  onModuleInit() {
    registerProvider(this.youtube);
  }
}
