import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import type { StorageProvider, StoredObject } from './storage.interface';

/**
 * Production storage.
 *
 * The bucket must be private. Objects are read through pre-signed URLs that
 * expire, so a link copied out of a chat stops working — which is the point,
 * given deliverables and media kits are commercially sensitive.
 *
 * Works with any S3-compatible endpoint (R2, Spaces, MinIO) via S3_ENDPOINT,
 * so this is not a commitment to one vendor.
 */
@Injectable()
export class S3Storage implements StorageProvider {
  readonly name = 's3';
  private client?: S3Client;
  private publicClient?: S3Client;

  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return !!this.config.get('S3_BUCKET') && !!this.config.get('S3_ACCESS_KEY_ID');
  }

  /**
   * The client used for signing links a *browser* will open.
   *
   * The upload client talks to the storage service over the internal network,
   * which in compose means `http://minio:9000` — a hostname that resolves
   * inside the network and nowhere else. A URL signed with it is correct and
   * completely unreachable from a phone or a laptop.
   *
   * The signature covers the host, so this cannot be fixed by rewriting the
   * URL afterwards: it has to be signed against the address the client will
   * actually use. `S3_PUBLIC_ENDPOINT` is that address. On AWS the two are the
   * same and this is never set.
   */
  private signer(): S3Client {
    const publicEndpoint = this.config.get<string>('S3_PUBLIC_ENDPOINT');
    if (!publicEndpoint) return this.s3();
    this.publicClient ??= new S3Client({
      region: this.config.get('S3_REGION', 'ap-south-1'),
      endpoint: publicEndpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: this.config.get<string>('S3_ACCESS_KEY_ID')!,
        secretAccessKey: this.config.get<string>('S3_SECRET_ACCESS_KEY')!,
      },
    });
    return this.publicClient;
  }

  private s3(): S3Client {
    this.client ??= new S3Client({
      region: this.config.get('S3_REGION', 'ap-south-1'),
      ...(this.config.get('S3_ENDPOINT') && {
        endpoint: this.config.get<string>('S3_ENDPOINT'),
        forcePathStyle: true,
      }),
      credentials: {
        accessKeyId: this.config.get<string>('S3_ACCESS_KEY_ID')!,
        secretAccessKey: this.config.get<string>('S3_SECRET_ACCESS_KEY')!,
      },
    });
    return this.client;
  }

  private bucket(): string {
    return this.config.get<string>('S3_BUCKET')!;
  }

  async put({ body, contentType, key }: { body: Buffer; contentType: string; key: string }): Promise<StoredObject> {
    await this.s3().send(
      new PutObjectCommand({
        Bucket: this.bucket(),
        Key: key,
        Body: body,
        ContentType: contentType,
        // Force download rather than render. Without it a stored SVG or HTML
        // executes on our own origin when opened.
        ContentDisposition: 'attachment',
      }),
    );
    return { key, size: body.length, contentType };
  }

  signedUrl(key: string, expiresInSeconds = 900): Promise<string> {
    return getSignedUrl(this.signer(), new GetObjectCommand({ Bucket: this.bucket(), Key: key }), {
      expiresIn: expiresInSeconds,
    });
  }

  async delete(key: string): Promise<void> {
    await this.s3().send(new DeleteObjectCommand({ Bucket: this.bucket(), Key: key }));
  }
}
