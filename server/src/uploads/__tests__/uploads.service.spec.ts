import { NotFoundException, PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';

import { MAX_BYTES } from '../../storage/storage.interface';
import { UploadsService } from '../uploads.service';

/**
 * The upload endpoint takes bytes from anyone with an account, so what it
 * refuses matters more than what it accepts.
 */

const OWNER = 'user-1';
const STRANGER = 'user-2';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]);

function file(overrides: Partial<Express.Multer.File> = {}): Express.Multer.File {
  return {
    buffer: JPEG,
    size: JPEG.length,
    mimetype: 'image/jpeg',
    originalname: 'holiday.jpg',
  } as Express.Multer.File;
}

function makeService(stored?: unknown) {
  const storage = {
    name: 'local',
    put: jest.fn().mockImplementation(({ key, contentType, body }) =>
      Promise.resolve({ key, contentType, size: body.length }),
    ),
    signedUrl: jest.fn().mockResolvedValue('/api/files/signed?sig=abc'),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const prisma = {
    file: {
      create: jest.fn().mockImplementation(({ data }) =>
        Promise.resolve({ id: 'file-1', createdAt: new Date(), ...data }),
      ),
      findFirst: jest.fn().mockResolvedValue(stored ?? null),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  return { service: new UploadsService(prisma as never, storage as never), storage, prisma };
}

const record = {
  id: 'file-1',
  userId: OWNER,
  originalName: 'holiday.jpg',
  mimeType: 'image/jpeg',
  size: 104n,
  storageKey: 'u/user-1/abc.jpg',
  folder: '/',
  createdAt: new Date(),
};

describe('upload', () => {
  it('stores the file under a generated key, not the name the client sent', async () => {
    const { service, storage } = makeService();
    await service.upload(OWNER, file());

    const key = storage.put.mock.calls[0][0].key;
    expect(key).toMatch(/^u\/user-1\/[0-9a-f-]{36}\.jpg$/);
    expect(key).not.toContain('holiday');
  });

  it('trusts the bytes over the declared type', async () => {
    const { service, storage } = makeService();
    // A PDF announced as a jpeg. Both are allowed, so this is purely about
    // which one we believe — and the client's label loses.
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(50)]);
    await service.upload(OWNER, { ...file(), buffer: pdf, mimetype: 'image/jpeg' } as Express.Multer.File);
    expect(storage.put.mock.calls[0][0].contentType).toBe('application/pdf');
    expect(storage.put.mock.calls[0][0].key).toMatch(/\.pdf$/);
  });

  it('refuses an executable renamed to .jpg', async () => {
    const { service, storage } = makeService();
    const exe = Buffer.concat([Buffer.from('MZ\x90\x00'), Buffer.alloc(50)]);
    await expect(
      service.upload(OWNER, { ...file(), buffer: exe } as Express.Multer.File),
    ).rejects.toThrow(UnsupportedMediaTypeException);
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('refuses an oversized file even if the interceptor let it through', async () => {
    const { service } = makeService();
    await expect(
      service.upload(OWNER, { ...file(), size: MAX_BYTES + 1 } as Express.Multer.File),
    ).rejects.toThrow(PayloadTooLargeException);
  });

  it('refuses an empty upload', async () => {
    const { service } = makeService();
    await expect(
      service.upload(OWNER, { ...file(), buffer: Buffer.alloc(0), size: 0 } as Express.Multer.File),
    ).rejects.toThrow('No file was uploaded');
  });

  it('records the sniffed type, so the database cannot be poisoned by the header', async () => {
    const { service, prisma } = makeService();
    await service.upload(OWNER, { ...file(), mimetype: 'text/html' } as Express.Multer.File);
    // Claiming text/html over jpeg bytes changes nothing: the stored type is
    // what the file actually is, which is what makes serving it safe.
    expect(prisma.file.create.mock.calls[0][0].data.mimeType).toBe('image/jpeg');
  });

  it('returns a signed URL and never a raw path', async () => {
    const { service } = makeService();
    const result = await service.upload(OWNER, file());
    expect(result.url).toContain('sig=');
    expect(result.size).toBe(JPEG.length);
    // BigInt would break JSON.stringify on the way out.
    expect(typeof result.size).toBe('number');
  });

  it('does not persist the URL, because it expires', async () => {
    const { service, prisma } = makeService();
    await service.upload(OWNER, file());
    expect(prisma.file.create.mock.calls[0][0].data.url).toBe('');
  });
});

describe('access control', () => {
  it('re-signs a link for the owner', async () => {
    const { service } = makeService(record);
    await expect(service.signedUrlFor(OWNER, 'file-1')).resolves.toMatchObject({ id: 'file-1' });
  });

  it('will not re-sign someone else’s file', async () => {
    // findFirst is scoped by userId, so a stranger's lookup finds nothing.
    const { service, prisma } = makeService();
    await expect(service.signedUrlFor(STRANGER, 'file-1')).rejects.toThrow(NotFoundException);
    expect(prisma.file.findFirst.mock.calls[0][0].where.userId).toBe(STRANGER);
  });

  it('will not delete someone else’s file', async () => {
    const { service, storage } = makeService();
    await expect(service.remove(STRANGER, 'file-1')).rejects.toThrow(NotFoundException);
    expect(storage.delete).not.toHaveBeenCalled();
  });
});

describe('remove', () => {
  it('soft-deletes the row and drops the object', async () => {
    const { service, prisma, storage } = makeService(record);
    await service.remove(OWNER, 'file-1');
    expect(prisma.file.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
    expect(storage.delete).toHaveBeenCalledWith('u/user-1/abc.jpg');
  });

  it('still succeeds when the storage backend fails to delete', async () => {
    const { service, storage } = makeService(record);
    storage.delete.mockRejectedValue(new Error('S3 is down'));
    // The user asked for it gone; an orphaned object is our problem, not theirs.
    await expect(service.remove(OWNER, 'file-1')).resolves.toEqual({ success: true });
  });
});
