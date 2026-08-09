import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';

import type { StorageProvider, StoredObject } from './storage.interface';

/**
 * Local disk, for development only.
 *
 * Still signs its URLs, so the access-control behaviour matches production
 * rather than "it works locally and leaks in prod". Signing uses JWT_SECRET
 * because the alternative — a public path — is what this replaces.
 */
@Injectable()
export class LocalStorage implements StorageProvider {
  readonly name = 'local';
  private dir: string;

  constructor(private config: ConfigService) {
    this.dir = config.get('UPLOAD_DIR', './uploads');
  }

  async put({ body, contentType, key }: { body: Buffer; contentType: string; key: string }): Promise<StoredObject> {
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    // Async: writeFileSync blocked the event loop for the whole write, which
    // on a 50MB upload stalls every other request.
    await fs.writeFile(full, body);
    return { key, size: body.length, contentType };
  }

  async signedUrl(key: string, expiresInSeconds = 900): Promise<string> {
    const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const sig = this.sign(key, expires);
    return `/api/files/${encodeURIComponent(key)}?expires=${expires}&sig=${sig}`;
  }

  async delete(key: string): Promise<void> {
    await fs.rm(this.resolve(key), { force: true });
  }

  /** Used by the file controller to check a link before serving. */
  verify(key: string, expires: number, sig: string): boolean {
    if (!Number.isFinite(expires) || expires < Math.floor(Date.now() / 1000)) return false;
    const expected = Buffer.from(this.sign(key, expires));
    const given = Buffer.from(sig);
    // Constant time: a plain === leaks how much of the signature matched.
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  private sign(key: string, expires: number): string {
    const secret = this.config.get<string>('JWT_SECRET') ?? 'dev';
    return createHmac('sha256', secret).update(`${key}:${expires}`).digest('hex');
  }

  /**
   * Keys are generated, never taken from the client — but resolving through
   * the base directory means a crafted key still cannot escape it.
   */
  private resolve(key: string): string {
    const base = path.resolve(this.dir);
    const full = path.resolve(base, key);
    if (!full.startsWith(base + path.sep)) {
      throw new Error('Invalid storage key');
    }
    return full;
  }
}
