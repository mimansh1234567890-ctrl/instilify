import { BadRequestException, Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { createReadStream, existsSync } from 'fs';
import * as path from 'path';

import { LocalStorage } from '../storage/local.storage';
import { TYPE_BY_EXTENSION } from '../storage/storage.interface';

/**
 * Serves files that local disk storage signed.
 *
 * S3 signs its own URLs and clients fetch the bucket directly, so this route
 * only matters in development — but it enforces the same rule production does:
 * no signature, no file.
 *
 * There is no auth guard, because a signed URL *is* the credential. Putting a
 * bearer token here instead would mean an <Image src> could never load one.
 */
@ApiExcludeController()
@SkipThrottle()
@Controller('files')
export class FilesController {
  constructor(
    private local: LocalStorage,
    private config: ConfigService,
  ) {}

  @Get(':key')
  serve(
    @Param('key') key: string,
    @Query('expires') expires: string,
    @Query('sig') sig: string,
    @Res() res: Response,
  ) {
    if (!sig || !this.local.verify(key, Number(expires), sig)) {
      // One message for "wrong signature" and "expired" alike — distinguishing
      // them tells an attacker which half they got right.
      throw new BadRequestException('This link is invalid or has expired');
    }

    const base = path.resolve(this.config.get('UPLOAD_DIR', './uploads'));
    const full = path.resolve(base, key);
    if (!full.startsWith(base + path.sep) || !existsSync(full)) {
      throw new BadRequestException('This link is invalid or has expired');
    }

    // The extension came from our own allowlist when the key was generated, so
    // it maps back to a type without another database read. Anything else is
    // deliberately generic rather than guessed.
    const ext = key.split('.').pop()?.toLowerCase() ?? '';
    res.setHeader('Content-Type', TYPE_BY_EXTENSION[ext] ?? 'application/octet-stream');

    // Never inline. A stored file rendered on our own origin is a script
    // running with our cookies. `<img src>` ignores this header, so avatars
    // and media kits still display in the app — it only stops a file being
    // opened as a page.
    res.setHeader('Content-Disposition', 'attachment');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    createReadStream(full).pipe(res);
  }
}
