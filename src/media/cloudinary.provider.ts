import { Inject, Injectable, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UploadApiResponse, v2 as cloudinary } from 'cloudinary';
import { Environment } from '../config/environment.schema';
import {
  MediaDeleteResult,
  MediaProvider,
  MediaProviderError,
  MediaProviderUploadInput,
  MediaProviderUploadResult,
} from './media.types';

export const CLOUDINARY_CLIENT = Symbol('CLOUDINARY_CLIENT');
export type CloudinaryClient = typeof cloudinary;

export function createCloudinaryClient(
  config: ConfigService<Environment, true>,
): CloudinaryClient {
  cloudinary.config({
    cloud_name: config.getOrThrow('CLOUDINARY_CLOUD_NAME', { infer: true }),
    api_key: config.getOrThrow('CLOUDINARY_API_KEY', { infer: true }),
    api_secret: config.getOrThrow('CLOUDINARY_API_SECRET', { infer: true }),
    secure: true,
  });

  return cloudinary;
}

export const cloudinaryClientProvider: Provider = {
  provide: CLOUDINARY_CLIENT,
  inject: [ConfigService],
  useFactory: createCloudinaryClient,
};

@Injectable()
export class CloudinaryProvider implements MediaProvider {
  constructor(
    @Inject(CLOUDINARY_CLIENT)
    private readonly client: CloudinaryClient,
  ) {}

  uploadImage(
    input: MediaProviderUploadInput,
  ): Promise<MediaProviderUploadResult> {
    return new Promise((resolve, reject) => {
      try {
        const uploadStream = this.client.uploader.upload_stream(
          {
            resource_type: 'image',
            folder: input.folder,
            public_id: input.publicId,
            overwrite: false,
            unique_filename: false,
            use_filename: false,
            discard_original_filename: true,
            image_metadata: false,
            transformation: [{ flags: 'strip_profile' }],
            type: input.deliveryType ?? 'upload',
          },
          (error, result) => {
            if (error || !result) {
              reject(new MediaProviderError('upload'));
              return;
            }

            try {
              resolve(this.mapUploadResult(result));
            } catch {
              reject(new MediaProviderError('upload'));
            }
          },
        );

        uploadStream.end(input.buffer);
      } catch {
        reject(new MediaProviderError('upload'));
      }
    });
  }

  async deleteImage(
    publicId: string,
    deliveryType: 'upload' | 'authenticated' = 'upload',
  ): Promise<MediaDeleteResult> {
    try {
      const result = (await this.client.uploader.destroy(publicId, {
        resource_type: 'image',
        type: deliveryType,
        invalidate: true,
      })) as { result?: unknown };

      if (result.result === 'ok') {
        return { deleted: true };
      }

      if (result.result === 'not found') {
        return { deleted: false };
      }

      throw new MediaProviderError('delete');
    } catch (error) {
      if (error instanceof MediaProviderError) {
        throw error;
      }

      throw new MediaProviderError('delete');
    }
  }

  createPrivateDownloadUrl(
    publicId: string,
    format: string,
    expiresAt: number,
  ): string {
    try {
      const url = this.client.utils.private_download_url(publicId, format, {
        resource_type: 'image',
        type: 'authenticated',
        expires_at: expiresAt,
        attachment: false,
      });
      if (!url.startsWith('https://')) throw new MediaProviderError('sign');
      return url;
    } catch {
      throw new MediaProviderError('sign');
    }
  }

  private mapUploadResult(
    result: UploadApiResponse,
  ): MediaProviderUploadResult {
    const providerAssetId = result.asset_id as unknown;

    if (
      typeof providerAssetId !== 'string' ||
      providerAssetId.length === 0 ||
      typeof result.public_id !== 'string' ||
      result.public_id.length === 0 ||
      typeof result.secure_url !== 'string' ||
      !result.secure_url.startsWith('https://') ||
      typeof result.format !== 'string' ||
      result.format.length === 0 ||
      !Number.isInteger(result.width) ||
      result.width <= 0 ||
      !Number.isInteger(result.height) ||
      result.height <= 0 ||
      !Number.isInteger(result.bytes) ||
      result.bytes <= 0
    ) {
      throw new MediaProviderError('upload');
    }

    return {
      providerAssetId,
      publicId: result.public_id,
      secureUrl: result.secure_url,
      format: result.format.toLowerCase(),
      width: result.width,
      height: result.height,
      sizeBytes: result.bytes,
    };
  }
}
