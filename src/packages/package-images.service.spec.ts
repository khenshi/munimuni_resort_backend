import { CatalogCacheService } from '../common/cache/catalog-cache.service';
import { BadGatewayException, BadRequestException } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import type { AuditService } from '../audit/audit.service';
import type { MediaService } from '../media/media.service';
import { MediaProviderError } from '../media/media.types';
import type { PrismaService } from '../prisma/prisma.service';
import { PackageImagesService } from './package-images.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['packages:update'],
  mustChangePassword: false,
};
const context = { ipAddress: '127.0.0.1', userAgent: 'test' };
const packageId = 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38';
const firstImageId = '37d80af8-0542-45c8-a8c3-ea4bcba47725';
const secondImageId = '748e96f3-f52a-4ea0-90b8-51e2ff658f87';

function imageRecord(
  overrides: Partial<ReturnType<typeof baseImageRecord>> = {},
) {
  return { ...baseImageRecord(), ...overrides };
}

function baseImageRecord() {
  return {
    id: firstImageId,
    packageId,
    providerAssetId: 'asset-1',
    publicId: 'munimuni/test/packages/package/image-1',
    secureUrl: 'https://res.cloudinary.com/test/image/upload/image-1.jpg',
    format: 'jpg',
    mimeType: 'image/jpeg',
    width: 1600,
    height: 1200,
    sizeBytes: 123_456,
    altText: 'Pool view',
    position: 0,
    isCover: true,
    createdAt: new Date('2026-08-27T08:00:00.000Z'),
    updatedAt: new Date('2026-08-27T08:00:00.000Z'),
  };
}

describe('PackageImagesService', () => {
  const createImage = jest.fn<
    Promise<ReturnType<typeof imageRecord>>,
    [{ data: Record<string, unknown> }]
  >();
  const database = {
    package: { findUnique: jest.fn() },
    packageImage: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: createImage,
      updateMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const media = {
    uploadImage: jest.fn(),
    deleteImage: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const logger = { error: jest.fn() };
  const service = new PackageImagesService(
    database as unknown as PrismaService,
    media as unknown as MediaService,
    audit as unknown as AuditService,
    logger as unknown as PinoLogger,
    {
      afterCommit: async (_families: unknown, work: () => Promise<unknown>) =>
        work(),
      read: async (
        _family: unknown,
        _inputs: unknown,
        _schema: unknown,
        loader: () => Promise<unknown>,
      ) => loader(),
    } as unknown as CatalogCacheService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.package.findUnique.mockResolvedValue({
      id: packageId,
      _count: { images: 0 },
    });
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    media.uploadImage.mockResolvedValue({
      providerAssetId: 'asset-1',
      publicId: 'munimuni/test/packages/package/image-1',
      secureUrl: 'https://res.cloudinary.com/test/image/upload/image-1.jpg',
      format: 'jpg',
      mimeType: 'image/jpeg',
      width: 1600,
      height: 1200,
      sizeBytes: 123_456,
    });
    media.deleteImage.mockResolvedValue({ deleted: true });
    audit.record.mockResolvedValue(undefined);
  });

  it('uploads the first package image as cover and audits safe metadata', async () => {
    database.packageImage.findMany.mockResolvedValue([]);
    database.packageImage.updateMany.mockResolvedValue({ count: 0 });
    database.packageImage.create.mockResolvedValue(imageRecord());
    const file = {} as Express.Multer.File;

    await expect(
      service.upload(actor, packageId, file, { altText: 'Pool view' }, context),
    ).resolves.toEqual({
      id: firstImageId,
      url: 'https://res.cloudinary.com/test/image/upload/image-1.jpg',
      width: 1600,
      height: 1200,
      format: 'jpg',
      altText: 'Pool view',
      position: 0,
      isCover: true,
    });
    expect(media.uploadImage).toHaveBeenCalledWith({
      file,
      target: { resourceType: 'packages', resourceId: packageId },
    });
    expect(database.packageImage.create).toHaveBeenCalledTimes(1);
    const createCall = createImage.mock.calls[0]?.[0];
    expect(createCall?.data).toMatchObject({
      packageId,
      position: 0,
      isCover: true,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'package.image_uploaded',
        targetId: packageId,
        details: {
          imageId: firstImageId,
          position: 0,
          isCover: true,
          altText: 'Pool view',
        },
      }),
      database,
    );
  });

  it('rejects a full gallery before uploading to the provider', async () => {
    database.package.findUnique.mockResolvedValue({
      id: packageId,
      _count: { images: 10 },
    });

    await expect(
      service.upload(actor, packageId, undefined, {}, context),
    ).rejects.toThrow(BadRequestException);
    expect(media.uploadImage).not.toHaveBeenCalled();
  });

  it('returns 502 when the provider rejects an otherwise valid upload', async () => {
    media.uploadImage.mockRejectedValue(new MediaProviderError('upload'));

    await expect(
      service.upload(actor, packageId, undefined, {}, context),
    ).rejects.toThrow(BadGatewayException);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('deletes an uploaded provider asset when the database save fails', async () => {
    database.packageImage.findMany.mockResolvedValue([]);
    database.packageImage.create.mockRejectedValue(
      new Error('database unavailable'),
    );

    await expect(
      service.upload(actor, packageId, undefined, {}, context),
    ).rejects.toThrow('database unavailable');
    expect(media.deleteImage).toHaveBeenCalledWith(
      'munimuni/test/packages/package/image-1',
    );
  });

  it('logs a cleanup failure without replacing the database error', async () => {
    database.packageImage.findMany.mockResolvedValue([]);
    database.packageImage.create.mockRejectedValue(
      new Error('database unavailable'),
    );
    media.deleteImage.mockRejectedValue(new MediaProviderError('delete'));

    await expect(
      service.upload(actor, packageId, undefined, {}, context),
    ).rejects.toThrow('database unavailable');
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ packageId }),
      'Package image database save failed and provider cleanup also failed',
    );
  });

  it('requires a reorder request to contain every image exactly once', async () => {
    database.packageImage.findMany.mockResolvedValue([
      imageRecord(),
      imageRecord({ id: secondImageId, position: 1, isCover: false }),
    ]);

    await expect(
      service.reorder(actor, packageId, { imageIds: [firstImageId] }, context),
    ).rejects.toThrow(BadRequestException);
    expect(database.packageImage.updateMany).not.toHaveBeenCalled();
  });

  it('uses temporary positions before applying the requested order', async () => {
    const first = imageRecord();
    const second = imageRecord({
      id: secondImageId,
      providerAssetId: 'asset-2',
      position: 1,
      isCover: false,
    });
    database.packageImage.findMany
      .mockResolvedValueOnce([first, second])
      .mockResolvedValueOnce([
        { ...second, position: 0 },
        { ...first, position: 1 },
      ]);
    database.packageImage.updateMany.mockResolvedValue({ count: 2 });
    database.packageImage.update.mockResolvedValue(first);

    await expect(
      service.reorder(
        actor,
        packageId,
        { imageIds: [secondImageId, firstImageId] },
        context,
      ),
    ).resolves.toEqual({
      images: [
        expect.objectContaining({ id: secondImageId, position: 0 }),
        expect.objectContaining({ id: firstImageId, position: 1 }),
      ],
    });
    expect(database.packageImage.updateMany).toHaveBeenCalledWith({
      where: { packageId },
      data: { position: { increment: 10 } },
    });
    expect(database.packageImage.update).toHaveBeenNthCalledWith(1, {
      where: { id: secondImageId },
      data: { position: 0 },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'package.images_reordered' }),
      database,
    );
  });

  it('unsets the previous cover when selecting a new one', async () => {
    const before = imageRecord({
      id: secondImageId,
      providerAssetId: 'asset-2',
      position: 1,
      isCover: false,
    });
    const after = { ...before, isCover: true };
    database.packageImage.findFirst.mockResolvedValue(before);
    database.packageImage.updateMany.mockResolvedValue({ count: 1 });
    database.packageImage.update.mockResolvedValue(after);

    await expect(
      service.update(
        actor,
        packageId,
        secondImageId,
        { isCover: true },
        context,
      ),
    ).resolves.toEqual(expect.objectContaining({ isCover: true }));
    expect(database.packageImage.updateMany).toHaveBeenCalledWith({
      where: {
        packageId,
        isCover: true,
        id: { not: secondImageId },
      },
      data: { isCover: false },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'package.image_updated' }),
      database,
    );
  });

  it('deletes provider data, compacts positions, and promotes a new cover', async () => {
    const deleted = imageRecord();
    const second = imageRecord({
      id: secondImageId,
      providerAssetId: 'asset-2',
      publicId: 'image-2',
      position: 1,
      isCover: false,
    });
    database.packageImage.findFirst.mockResolvedValue(deleted);
    database.packageImage.delete.mockResolvedValue(deleted);
    database.packageImage.findMany.mockResolvedValue([second]);
    database.packageImage.update.mockResolvedValue(second);

    await expect(
      service.delete(actor, packageId, firstImageId, context),
    ).resolves.toBeUndefined();
    expect(media.deleteImage).toHaveBeenCalledWith(deleted.publicId);
    expect(database.packageImage.update).toHaveBeenCalledWith({
      where: { id: secondImageId },
      data: { position: 0 },
    });
    expect(database.packageImage.update).toHaveBeenCalledWith({
      where: { id: secondImageId },
      data: { isCover: true },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'package.image_deleted' }),
      database,
    );
  });
});
