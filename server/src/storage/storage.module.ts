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

        /**
         * In production, refuse to start rather than fall back.
         *
         * This logged an error and then returned local disk anyway, which is
         * the worst of both: the deploy succeeds, creators upload their
         * deliverables, and the files vanish the next time the container is
         * replaced — which for most hosts is the next deploy. Nobody notices
         * until a dispute needs the evidence that is no longer there.
         *
         * A crash-loop on boot is loud, immediate, and fixed by setting three
         * environment variables. Silent data loss is none of those things.
         */
        if (config.get('NODE_ENV') === 'production') {
          throw new Error(
            'S3 is not configured and this is a production build. Uploaded files would be written to container disk and lost on the next deploy. Set S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY (S3_ENDPOINT too for R2, Spaces or MinIO).',
          );
        }

        new Logger('Storage').warn(
          'S3 is not configured — using local disk. Fine for development; the app will refuse to boot like this in production.',
        );
        return local;
      },
    },
  ],
  exports: [STORAGE_PROVIDER, LocalStorage],
})
export class StorageModule {}
