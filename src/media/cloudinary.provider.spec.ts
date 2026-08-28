import type {
  UploadApiErrorResponse,
  UploadApiOptions,
  UploadApiResponse,
} from 'cloudinary';
import { CloudinaryClient, CloudinaryProvider } from './cloudinary.provider';
import { MediaProviderError } from './media.types';

type UploadCallback = (
  error?: UploadApiErrorResponse,
  result?: UploadApiResponse,
) => void;

const uploadResponse = {
  asset_id: 'asset-123',
  public_id: 'munimuni/test/packages/package-1/image-1',
  secure_url: 'https://res.cloudinary.com/test/image/upload/image-1.jpg',
  format: 'JPG',
  width: 1600,
  height: 1200,
  bytes: 123_456,
} as unknown as UploadApiResponse;

describe('CloudinaryProvider', () => {
  const uploadStream = jest.fn();
  const destroy = jest.fn();
  const privateDownloadUrl = jest.fn();
  const client = {
    uploader: { upload_stream: uploadStream, destroy },
    utils: { private_download_url: privateDownloadUrl },
  } as unknown as CloudinaryClient;
  const provider = new CloudinaryProvider(client);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('maps a Cloudinary upload response to provider-neutral metadata', async () => {
    const end = jest.fn();
    uploadStream.mockImplementation(
      (_options: UploadApiOptions, callback: UploadCallback) => {
        end.mockImplementation(() => callback(undefined, uploadResponse));
        return { end };
      },
    );
    const buffer = Buffer.from([0xff, 0xd8, 0xff]);

    await expect(
      provider.uploadImage({
        buffer,
        folder: 'munimuni/test/packages/package-1',
        publicId: 'image-1',
      }),
    ).resolves.toEqual({
      providerAssetId: 'asset-123',
      publicId: 'munimuni/test/packages/package-1/image-1',
      secureUrl: 'https://res.cloudinary.com/test/image/upload/image-1.jpg',
      format: 'jpg',
      width: 1600,
      height: 1200,
      sizeBytes: 123_456,
    });
    expect(uploadStream).toHaveBeenCalledWith(
      expect.objectContaining({
        resource_type: 'image',
        folder: 'munimuni/test/packages/package-1',
        public_id: 'image-1',
        overwrite: false,
        discard_original_filename: true,
        image_metadata: false,
        transformation: [{ flags: 'strip_profile' }],
      }),
      expect.any(Function),
    );
    expect(end).toHaveBeenCalledWith(buffer);
  });

  it('returns a sanitized error when Cloudinary rejects an upload', async () => {
    uploadStream.mockImplementation(
      (_options: UploadApiOptions, callback: UploadCallback) => ({
        end: () =>
          callback({
            message: 'provider response containing sensitive details',
            name: 'Error',
            http_code: 500,
          }),
      }),
    );

    const promise = provider.uploadImage({
      buffer: Buffer.from([0xff, 0xd8, 0xff]),
      folder: 'munimuni/test/packages/package-1',
      publicId: 'image-1',
    });

    await expect(promise).rejects.toEqual(new MediaProviderError('upload'));
    await expect(promise).rejects.not.toThrow('sensitive details');
  });

  it('creates a time-limited authenticated delivery URL', () => {
    privateDownloadUrl.mockReturnValue('https://api.cloudinary.com/signed');

    expect(
      provider.createPrivateDownloadUrl('proof-id', 'jpg', 1_800_000_000),
    ).toBe('https://api.cloudinary.com/signed');
    expect(privateDownloadUrl).toHaveBeenCalledWith('proof-id', 'jpg', {
      resource_type: 'image',
      type: 'authenticated',
      expires_at: 1_800_000_000,
      attachment: false,
    });
  });

  it('rejects incomplete provider metadata', async () => {
    uploadStream.mockImplementation(
      (_options: UploadApiOptions, callback: UploadCallback) => ({
        end: () =>
          callback(undefined, {
            ...uploadResponse,
            asset_id: undefined,
          }),
      }),
    );

    await expect(
      provider.uploadImage({
        buffer: Buffer.from([0xff, 0xd8, 0xff]),
        folder: 'munimuni/test/packages/package-1',
        publicId: 'image-1',
      }),
    ).rejects.toEqual(new MediaProviderError('upload'));
  });

  it.each([
    ['ok', true],
    ['not found', false],
  ])('maps the Cloudinary delete result %s', async (result, deleted) => {
    destroy.mockResolvedValue({ result });

    await expect(provider.deleteImage('stored-public-id')).resolves.toEqual({
      deleted,
    });
    expect(destroy).toHaveBeenCalledWith('stored-public-id', {
      resource_type: 'image',
      type: 'upload',
      invalidate: true,
    });
  });

  it('sanitizes unexpected delete failures', async () => {
    destroy.mockRejectedValue(
      new Error('provider response containing sensitive details'),
    );

    const promise = provider.deleteImage('stored-public-id');

    await expect(promise).rejects.toEqual(new MediaProviderError('delete'));
    await expect(promise).rejects.not.toThrow('sensitive details');
  });
});
