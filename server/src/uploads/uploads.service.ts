import { BadRequestException, Inject, Injectable, NotFoundException, PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import { randomUUID } from 'crypto';

import { PrismaService } from '../common/prisma.service';
import {
  ALLOWED_TYPES,
  MAX_BYTES,
  STORAGE_PROVIDER,
  sniffContentType,
  type StorageProvider,
} from '../storage/storage.interface';

/**
 * Accepting a file from the internet.
 *
 * What this used to do: take the client's filename, keep its extension, write
 * it to local disk, and return a public path. That trusted three things it had
 * no business trusting — the name, the type, and the idea that the file should
 * be readable by anyone who guesses the URL.
 *
 * Now the type is read from the file's own bytes, the key is generated, and
 * the only way back to the file is a signed URL that expires.
 */
@Injectable()
export class UploadsService {
  constructor(
    private prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private storage: StorageProvider,
  ) {}

  async upload(userId: string, file: Express.Multer.File, folder = '/') {
    if (!file?.buffer?.length) {
      throw new BadRequestException('No file was uploaded');
    }
    // Multer's own limit already rejects oversized uploads, but this service
    // is callable from anywhere and should not depend on its caller's config.
    if (file.size > MAX_BYTES) {
      throw new PayloadTooLargeException(`Files must be ${MAX_BYTES / 1024 / 1024}MB or smaller`);
    }

    // The bytes decide the type, not the header the client sent and not the
    // extension on the name.
    const sniffed = sniffContentType(file.buffer);
    if (!sniffed || !ALLOWED_TYPES[sniffed]) {
      throw new UnsupportedMediaTypeException(
        `That file type is not allowed. Accepted: ${Object.keys(ALLOWED_TYPES).join(', ')}`,
      );
    }
    // `file.mimetype` is deliberately ignored from here on. Rejecting on a
    // mismatch sounds stricter but only breaks honest clients — the mobile app
    // labels every pick `image/jpeg` by default, so a PNG from the gallery
    // would be refused. It adds no safety either, since what gets stored,
    // recorded and served is the sniffed type regardless of what was claimed.

    // Keyed by owner, so a bucket listing is at least segmented, and named
    // with a uuid so nothing is guessable from the original filename.
    const key = `u/${userId}/${randomUUID()}.${ALLOWED_TYPES[sniffed]}`;
    const stored = await this.storage.put({ body: file.buffer, contentType: sniffed, key });

    const record = await this.prisma.file.create({
      data: {
        userId,
        name: key.split('/').pop()!,
        // Kept only for display. It is never used to build a path.
        originalName: file.originalname?.slice(0, 255) ?? 'upload',
        mimeType: sniffed,
        size: BigInt(stored.size),
        // The permanent identifier is storageKey; url is a snapshot of a
        // signed link that will expire, so nothing should persist it.
        url: '',
        storageProvider: this.storage.name,
        storageKey: key,
        folder,
      },
    });

    return this.present(record);
  }

  /**
   * A fresh signed URL for a file the caller owns.
   *
   * Links expire by design, so clients need somewhere to come back to. The
   * ownership check is the access control — without it this endpoint would
   * happily re-sign anyone's file.
   */
  async signedUrlFor(userId: string, fileId: string, expiresInSeconds = 900) {
    const file = await this.prisma.file.findFirst({
      where: { id: fileId, userId, deletedAt: null },
    });
    if (!file) throw new NotFoundException('File not found');
    return this.present(file, expiresInSeconds);
  }

  async list(userId: string, folder?: string) {
    const files = await this.prisma.file.findMany({
      where: { userId, deletedAt: null, ...(folder && { folder }) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return Promise.all(files.map((f) => this.present(f)));
  }

  /**
   * Soft delete.
   *
   * The row stays so an audit trail survives, and the object goes so we are
   * not paying to store what a user asked us to remove. A storage failure is
   * not allowed to block the delete the user asked for — the row is already
   * marked, and an orphaned object is a cleanup job, not an error the user
   * should see.
   */
  async remove(userId: string, fileId: string) {
    const file = await this.prisma.file.findFirst({ where: { id: fileId, userId, deletedAt: null } });
    if (!file) throw new NotFoundException('File not found');

    await this.prisma.file.update({ where: { id: file.id }, data: { deletedAt: new Date() } });
    try {
      await this.storage.delete(file.storageKey);
    } catch {
      // Left for the sweeper; the file is already invisible to the user.
    }
    return { success: true };
  }

  private async present(file: {
    id: string;
    originalName: string;
    mimeType: string;
    size: bigint;
    storageKey: string;
    folder: string;
    createdAt: Date;
  }, expiresInSeconds = 900) {
    return {
      id: file.id,
      name: file.originalName,
      mimeType: file.mimeType,
      // JSON cannot carry a BigInt, and a file size never needs one.
      size: Number(file.size),
      folder: file.folder,
      url: await this.storage.signedUrl(file.storageKey, expiresInSeconds),
      expiresIn: expiresInSeconds,
      createdAt: file.createdAt,
    };
  }
}
