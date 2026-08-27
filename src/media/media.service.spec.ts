import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import { ImageFileValidator } from './image-file.validator';
import { MediaService } from './media.service';
import {
  InvalidMediaStorageTargetError,
  MediaProvider,
  ValidatedImageFile,
} from './media.types';

describe('MediaService', () => {
  const validatedFile: ValidatedImageFile = {
    buffer: Buffer.from([0xff, 0xd8, 0xff]),
    mimeType: 'image/jpeg',
    sizeBytes: 3,
  };
  const validate = jest.fn<
    ReturnType<ImageFileValidator['validate']>,
    Parameters<ImageFileValidator['validate']>
  >(() => validatedFile);
  const fileValidator = { validate } as unknown as ImageFileValidator;
  const uploadImage: jest.MockedFunction<MediaProvider['uploadImage']> =
    jest.fn();
  const deleteImage: jest.MockedFunction<MediaProvider['deleteImage']> =
    jest.fn();
  const provider: MediaProvider = { uploadImage, deleteImage };
  const config = {
    getOrThrow: jest.fn(() => 'test'),
  } as unknown as ConfigService<Environment, true>;
  const service = new MediaService(provider, fileValidator, config);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('builds an environment-scoped folder and returns validated MIME data', async () => {
    uploadImage.mockResolvedValue({
      providerAssetId: 'asset-123',
      publicId: 'stored-public-id',
      secureUrl: 'https://res.cloudinary.com/test/image.jpg',
      format: 'jpg',
      width: 1600,
      height: 1200,
      sizeBytes: 123_456,
    });
    const file = {} as Express.Multer.File;

    await expect(
      service.uploadImage({
        file,
        target: { resourceType: 'packages', resourceId: 'package-123' },
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        providerAssetId: 'asset-123',
        mimeType: 'image/jpeg',
      }),
    );
    expect(validate).toHaveBeenCalledWith(file);
    expect(uploadImage).toHaveBeenCalledTimes(1);
    const providerInput = uploadImage.mock.calls[0]?.[0];
    expect(providerInput?.buffer).toBe(validatedFile.buffer);
    expect(providerInput?.folder).toBe('munimuni/test/packages/package-123');
    expect(providerInput?.publicId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('rejects unsafe storage path segments before uploading', async () => {
    await expect(
      service.uploadImage({
        file: {} as Express.Multer.File,
        target: { resourceType: '../packages', resourceId: 'package-123' },
      }),
    ).rejects.toBeInstanceOf(InvalidMediaStorageTargetError);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('delegates deletion without exposing the provider', async () => {
    deleteImage.mockResolvedValue({ deleted: true });

    await expect(service.deleteImage('stored-public-id')).resolves.toEqual({
      deleted: true,
    });
    expect(deleteImage).toHaveBeenCalledWith('stored-public-id');
  });
});
