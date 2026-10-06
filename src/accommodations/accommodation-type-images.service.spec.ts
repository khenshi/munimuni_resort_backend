import { CatalogCacheService } from '../common/cache/catalog-cache.service';
import { BadGatewayException, BadRequestException } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import type { AuditService } from '../audit/audit.service';
import type { MediaService } from '../media/media.service';
import { MediaProviderError } from '../media/media.types';
import type { PrismaService } from '../prisma/prisma.service';
import { AccommodationTypeImagesService } from './accommodation-type-images.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['accommodations:update'],
  mustChangePassword: false,
};
const context = { ipAddress: '127.0.0.1', userAgent: 'test' };
const accommodationTypeId = 'ce56cc18-9272-490c-900a-c459db55fef5';
const firstImageId = 'd7236e2e-9f0f-4536-97d2-7dcde7312d33';
const secondImageId = '2e4e3f0a-470f-40a1-96b4-2ce73e4ca21d';

function imageRecord(
  overrides: Partial<ReturnType<typeof baseImageRecord>> = {},
) {
  return { ...baseImageRecord(), ...overrides };
}

function baseImageRecord() {
  return {
    id: firstImageId,
    accommodationTypeId,
    providerAssetId: 'asset-1',
    publicId: `munimuni/test/accommodation-types/${accommodationTypeId}/image-1`,
    secureUrl: 'https://res.cloudinary.com/test/image/upload/image-1.jpg',
    format: 'jpg',
    mimeType: 'image/jpeg',
    width: 1600,
    height: 1200,
    sizeBytes: 123_456,
    altText: 'Pool-facing deluxe room',
    position: 0,
    isCover: true,
    createdAt: new Date('2026-08-27T08:00:00.000Z'),
    updatedAt: new Date('2026-08-27T08:00:00.000Z'),
  };
}

describe('AccommodationTypeImagesService', () => {
  const createImage = jest.fn<
    Promise<ReturnType<typeof imageRecord>>,
    [{ data: Record<string, unknown> }]
  >();
  const database = {
    accommodationType: { findUnique: jest.fn() },
    accommodationTypeImage: {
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
  const service = new AccommodationTypeImagesService(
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
    database.accommodationType.findUnique.mockResolvedValue({
      id: accommodationTypeId,
      _count: { images: 0 },
    });
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    media.uploadImage.mockResolvedValue({
      providerAssetId: 'asset-1',
      publicId: `munimuni/test/accommodation-types/${accommodationTypeId}/image-1`,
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

  it('uploads the first image as cover and audits safe metadata', async () => {
    database.accommodationTypeImage.findMany.mockResolvedValue([]);
    database.accommodationTypeImage.updateMany.mockResolvedValue({ count: 0 });
    database.accommodationTypeImage.create.mockResolvedValue(imageRecord());
    const file = {} as Express.Multer.File;

    await expect(
      service.upload(
        actor,
        accommodationTypeId,
        file,
        { altText: 'Pool-facing deluxe room' },
        context,
      ),
    ).resolves.toEqual({
      id: firstImageId,
      url: 'https://res.cloudinary.com/test/image/upload/image-1.jpg',
      width: 1600,
      height: 1200,
      format: 'jpg',
      altText: 'Pool-facing deluxe room',
      position: 0,
      isCover: true,
    });
    expect(media.uploadImage).toHaveBeenCalledWith({
      file,
      target: {
        resourceType: 'accommodation-types',
        resourceId: accommodationTypeId,
      },
    });
    expect(database.accommodationTypeImage.create).toHaveBeenCalledTimes(1);
    const createCall = createImage.mock.calls[0]?.[0];
    expect(createCall?.data).toMatchObject({
      accommodationTypeId,
      position: 0,
      isCover: true,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'accommodation_type.image_uploaded',
        targetType: 'ACCOMMODATION_TYPE',
        targetId: accommodationTypeId,
      }),
      database,
    );
  });

  it('rejects a full gallery before uploading to the provider', async () => {
    database.accommodationType.findUnique.mockResolvedValue({
      id: accommodationTypeId,
      _count: { images: 10 },
    });

    await expect(
      service.upload(actor, accommodationTypeId, undefined, {}, context),
    ).rejects.toThrow(BadRequestException);
    expect(media.uploadImage).not.toHaveBeenCalled();
  });

  it('returns 502 when the provider rejects an otherwise valid upload', async () => {
    media.uploadImage.mockRejectedValue(new MediaProviderError('upload'));

    await expect(
      service.upload(actor, accommodationTypeId, undefined, {}, context),
    ).rejects.toThrow(BadGatewayException);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('cleans up the provider asset when the database save fails', async () => {
    database.accommodationTypeImage.findMany.mockResolvedValue([]);
    database.accommodationTypeImage.create.mockRejectedValue(
      new Error('database unavailable'),
    );

    await expect(
      service.upload(actor, accommodationTypeId, undefined, {}, context),
    ).rejects.toThrow('database unavailable');
    expect(media.deleteImage).toHaveBeenCalledWith(
      `munimuni/test/accommodation-types/${accommodationTypeId}/image-1`,
    );
  });

  it('requires a reorder request to contain every image exactly once', async () => {
    database.accommodationTypeImage.findMany.mockResolvedValue([
      imageRecord(),
      imageRecord({ id: secondImageId, position: 1, isCover: false }),
    ]);

    await expect(
      service.reorder(
        actor,
        accommodationTypeId,
        { imageIds: [firstImageId] },
        context,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(database.accommodationTypeImage.updateMany).not.toHaveBeenCalled();
  });

  it('uses temporary positions before applying the requested order', async () => {
    const first = imageRecord();
    const second = imageRecord({
      id: secondImageId,
      providerAssetId: 'asset-2',
      position: 1,
      isCover: false,
    });
    database.accommodationTypeImage.findMany
      .mockResolvedValueOnce([first, second])
      .mockResolvedValueOnce([
        { ...second, position: 0 },
        { ...first, position: 1 },
      ]);
    database.accommodationTypeImage.updateMany.mockResolvedValue({ count: 2 });
    database.accommodationTypeImage.update.mockResolvedValue(first);

    await expect(
      service.reorder(
        actor,
        accommodationTypeId,
        { imageIds: [secondImageId, firstImageId] },
        context,
      ),
    ).resolves.toEqual({
      images: [
        expect.objectContaining({ id: secondImageId, position: 0 }),
        expect.objectContaining({ id: firstImageId, position: 1 }),
      ],
    });
    expect(database.accommodationTypeImage.updateMany).toHaveBeenCalledWith({
      where: { accommodationTypeId },
      data: { position: { increment: 10 } },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'accommodation_type.images_reordered',
      }),
      database,
    );
  });

  it('unsets the previous cover in the same transaction', async () => {
    const before = imageRecord({
      id: secondImageId,
      position: 1,
      isCover: false,
    });
    const after = { ...before, isCover: true };
    database.accommodationTypeImage.findFirst.mockResolvedValue(before);
    database.accommodationTypeImage.updateMany.mockResolvedValue({ count: 1 });
    database.accommodationTypeImage.update.mockResolvedValue(after);

    await expect(
      service.update(
        actor,
        accommodationTypeId,
        secondImageId,
        { isCover: true },
        context,
      ),
    ).resolves.toEqual(expect.objectContaining({ isCover: true }));
    expect(database.accommodationTypeImage.updateMany).toHaveBeenCalledWith({
      where: {
        accommodationTypeId,
        isCover: true,
        id: { not: secondImageId },
      },
      data: { isCover: false },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'accommodation_type.image_updated' }),
      database,
    );
  });

  it('deletes through the provider, compacts order, and promotes a cover', async () => {
    const cover = imageRecord();
    const remaining = imageRecord({
      id: secondImageId,
      providerAssetId: 'asset-2',
      publicId: `munimuni/test/accommodation-types/${accommodationTypeId}/image-2`,
      position: 1,
      isCover: false,
    });
    database.accommodationTypeImage.findFirst
      .mockResolvedValueOnce(cover)
      .mockResolvedValueOnce(cover);
    database.accommodationTypeImage.delete.mockResolvedValue(cover);
    database.accommodationTypeImage.findMany.mockResolvedValue([remaining]);
    database.accommodationTypeImage.update.mockResolvedValue(remaining);

    await expect(
      service.delete(actor, accommodationTypeId, firstImageId, context),
    ).resolves.toBeUndefined();
    expect(media.deleteImage).toHaveBeenCalledWith(cover.publicId);
    expect(database.accommodationTypeImage.update).toHaveBeenNthCalledWith(1, {
      where: { id: secondImageId },
      data: { position: 0 },
    });
    expect(database.accommodationTypeImage.update).toHaveBeenNthCalledWith(2, {
      where: { id: secondImageId },
      data: { isCover: true },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'accommodation_type.image_deleted' }),
      database,
    );
  });
});
