import { ConfigService } from '@nestjs/config';

import { S3Storage } from '../s3.storage';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';

import { LocalStorage } from '../local.storage';
import { ALLOWED_TYPES, sniffContentType } from '../storage.interface';

/**
 * Two things are being defended here: what a file claims to be, and who can
 * read it. Both were previously taken on trust.
 */

const bytes = (...b: number[]) => Buffer.from(b);

describe('sniffContentType', () => {
  it('reads the type from the file, not from its name', () => {
    expect(sniffContentType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffContentType(bytes(0x89, 0x50, 0x4e, 0x47))).toBe('image/png');
    expect(sniffContentType(bytes(0x25, 0x50, 0x44, 0x46))).toBe('application/pdf');
  });

  it('recognises an mp4 by its ftyp box rather than its first four bytes', () => {
    const mp4 = Buffer.concat([bytes(0, 0, 0, 0x20), Buffer.from('ftypisom')]);
    expect(sniffContentType(mp4)).toBe('video/mp4');
  });

  it('refuses an executable that has been renamed to .jpg', () => {
    // MZ — a Windows PE header. The name and the Content-Type header would
    // both have said image/jpeg.
    expect(sniffContentType(Buffer.from('MZ\x90\x00'))).toBeNull();
  });

  it('refuses HTML, which is the type that turns a file host into an XSS host', () => {
    expect(sniffContentType(Buffer.from('<!doctype html><script>'))).toBeNull();
  });

  it('refuses an empty file', () => {
    expect(sniffContentType(Buffer.alloc(0))).toBeNull();
  });

  it('only ever returns types the allowlist knows', () => {
    const samples = [bytes(0xff, 0xd8, 0xff), bytes(0x89, 0x50, 0x4e, 0x47), bytes(0x47, 0x49, 0x46, 0x38)];
    for (const s of samples) {
      const t = sniffContentType(s)!;
      expect(ALLOWED_TYPES[t]).toBeDefined();
    }
  });
});

describe('LocalStorage', () => {
  let dir: string;
  let storage: LocalStorage;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'instilify-storage-'));
    const config = { get: (k: string, d?: unknown) => (k === 'UPLOAD_DIR' ? dir : k === 'JWT_SECRET' ? 'test-secret' : d) };
    storage = new LocalStorage(config as unknown as ConfigService);
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('round-trips a file', async () => {
    const stored = await storage.put({ body: Buffer.from('hello'), contentType: 'image/png', key: 'u/1/a.png' });
    expect(stored.size).toBe(5);
    expect(await fs.readFile(path.join(dir, 'u/1/a.png'), 'utf8')).toBe('hello');
  });

  it('accepts a URL it signed', async () => {
    const url = await storage.signedUrl('u/1/a.png');
    const { expires, sig } = parse(url);
    expect(storage.verify('u/1/a.png', expires, sig)).toBe(true);
  });

  it('rejects the same signature used for a different file', async () => {
    const url = await storage.signedUrl('u/1/mine.png');
    const { expires, sig } = parse(url);
    // Someone else's key with my signature is the whole attack.
    expect(storage.verify('u/2/theirs.png', expires, sig)).toBe(false);
  });

  it('rejects a link whose expiry has passed', async () => {
    const url = await storage.signedUrl('u/1/a.png', -60);
    const { expires, sig } = parse(url);
    expect(storage.verify('u/1/a.png', expires, sig)).toBe(false);
  });

  it('rejects a later expiry pasted onto an old signature', async () => {
    const url = await storage.signedUrl('u/1/a.png');
    const { sig } = parse(url);
    // The expiry is inside the signed payload, so extending it invalidates it.
    expect(storage.verify('u/1/a.png', Math.floor(Date.now() / 1000) + 99999, sig)).toBe(false);
  });

  it('refuses a key that climbs out of the upload directory', async () => {
    await expect(
      storage.put({ body: Buffer.from('x'), contentType: 'image/png', key: '../../etc/passwd' }),
    ).rejects.toThrow('Invalid storage key');
  });

  it('deletes without complaining about a file that is already gone', async () => {
    await expect(storage.delete('u/1/never-existed.png')).resolves.toBeUndefined();
  });
});

function parse(url: string) {
  const q = new URLSearchParams(url.split('?')[1]);
  return { expires: Number(q.get('expires')), sig: q.get('sig')! };
}

/**
 * Signed links have to be openable by whoever receives them.
 *
 * Inside compose the app reaches storage at `http://minio:9000`, which
 * resolves on the docker network and nowhere else. A link signed with that
 * host is valid and useless. Because the signature covers the host, rewriting
 * the URL afterwards breaks it — it has to be signed against the address the
 * client will really use.
 */
describe('S3Storage signs links a client can actually open', () => {
  const base = {
    S3_BUCKET: 'instilify-uploads',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
    S3_REGION: 'ap-south-1',
  } as Record<string, string>;

  function storageWith(extra: Record<string, string>) {
    const values = { ...base, ...extra };
    const config = { get: (k: string, d?: unknown) => values[k] ?? d };
    return new S3Storage(config as unknown as ConfigService);
  }

  it('signs against the public endpoint when the app reaches storage elsewhere', async () => {
    const storage = storageWith({
      S3_ENDPOINT: 'http://minio:9000',
      S3_PUBLIC_ENDPOINT: 'http://localhost:9000',
    });
    const url = await storage.signedUrl('u/abc');
    expect(url).toContain('localhost:9000');
    expect(url).not.toContain('minio:9000');
  });

  it('falls back to the one endpoint when there is only one', async () => {
    // AWS, R2 and Spaces are all reachable at the same address from both
    // sides, so the second variable is never set there.
    const storage = storageWith({ S3_ENDPOINT: 'https://xyz.r2.cloudflarestorage.com' });
    const url = await storage.signedUrl('u/abc');
    expect(url).toContain('xyz.r2.cloudflarestorage.com');
  });

  it('still produces a signature, not a bare URL', async () => {
    const storage = storageWith({
      S3_ENDPOINT: 'http://minio:9000',
      S3_PUBLIC_ENDPOINT: 'http://localhost:9000',
    });
    const url = await storage.signedUrl('u/abc');
    expect(url).toMatch(/X-Amz-Signature=/);
  });

  it('honours the expiry it is given', async () => {
    const storage = storageWith({ S3_ENDPOINT: 'http://minio:9000' });
    const url = await storage.signedUrl('u/abc', 60);
    expect(url).toContain('X-Amz-Expires=60');
  });
});
