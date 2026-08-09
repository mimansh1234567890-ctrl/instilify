import { Global, Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { LocalStorage } from './local.storage';
import { S3Storage } from './s3.storage';
import { STORAGE_PROVIDER } from './storage.interface';

/**
 * Picks the storage backend once, here, so no service anywhere else has to
 * know whether files are on disk or in a bucket.
 *
 * S3 wins when it is configured. Local disk is the fallback, and the log line
 * says so loudly in production — because a deploy that silently fell back to
 * local disk would lose every file on the next container restart, and would do
 * it quietly.
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    LocalStorage,
    S3Storage,
    {
      provide: STORAGE_PROVIDER,
      inject: [ConfigService, LocalStorage, S3Storage],
      useFactory: (config: ConfigService, local: LocalStorage, s3: S3Storage) => {
        if (s3.isConfigured()) return s3;
        if (config.get('NODE_ENV') === 'production') {
          new Logger('Storage').error(
            'S3 is not configured — falling back to local disk. Files will be lost when this container restarts. Set S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.',
          );
        }
        return local;
      },
    },
  ],
  exports: [STORAGE_PROVIDER, LocalStorage],
})
export class StorageModule {}
