/**
 * Where uploaded files live.
 *
 * Uploads were written to local disk with `fs.writeFileSync` and served from a
 * public path. That made the server stateful — two instances would each hold
 * half the files, and a container restart lost them — and it put every
 * deliverable and media kit on a URL anyone could guess.
 *
 * Behind this interface, local disk is a development convenience and S3 is
 * production, with the application unaware of which is in use.
 */

export type StoredObject = {
  /** Opaque key. Never a path built from user input. */
  key: string;
  size: number;
  contentType: string;
};

export interface StorageProvider {
  readonly name: string;

  put(params: { body: Buffer; contentType: string; key: string }): Promise<StoredObject>;

  /**
   * A time-limited URL. Files are private at rest; the only way to read one is
   * a link that expires, so a leaked URL stops working.
   */
  signedUrl(key: string, expiresInSeconds?: number): Promise<string>;

  delete(key: string): Promise<void>;
}

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

/**
 * What may be uploaded.
 *
 * An allowlist, not a blocklist: a blocklist is a promise to have thought of
 * every dangerous type, and HTML alone turns a file host into a way to run
 * scripts on your own domain.
 */
export const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

export const MAX_BYTES = 50 * 1024 * 1024;

/**
 * Extension back to type.
 *
 * Safe to trust, unlike the client's filename: keys are built from
 * `ALLOWED_TYPES`, so the extension on a stored key is one we chose.
 */
export const TYPE_BY_EXTENSION: Record<string, string> = Object.fromEntries(
  Object.entries(ALLOWED_TYPES).map(([type, ext]) => [ext, type]),
);

/**
 * The signature at the start of the file, which is harder to lie about than a
 * Content-Type header the client chose.
 *
 * A .exe renamed to .jpg with an image/jpeg header passes a header check and
 * fails this one.
 */
export function sniffContentType(buffer: Buffer): string | null {
  const startsWith = (...bytes: number[]) => bytes.every((b, i) => buffer[i] === b);

  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (startsWith(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (startsWith(0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  // RIFF....WEBP
  if (startsWith(0x52, 0x49, 0x46, 0x46) && buffer.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  // ISO base media: ....ftyp
  if (buffer.subarray(4, 8).toString() === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString();
    if (brand.startsWith('qt')) return 'video/quicktime';
    if (brand.startsWith('hei') || brand.startsWith('mif')) return 'image/heic';
    return 'video/mp4';
  }
  // ZIP container — docx and friends.
  if (startsWith(0x50, 0x4b, 0x03, 0x04)) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (startsWith(0xd0, 0xcf, 0x11, 0xe0)) return 'application/msword';

  return null;
}
