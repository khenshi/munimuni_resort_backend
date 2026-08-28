export const MEDIA_PROVIDER = Symbol('MEDIA_PROVIDER');

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

export const SUPPORTED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type SupportedImageMimeType =
  (typeof SUPPORTED_IMAGE_MIME_TYPES)[number];

export interface ValidatedImageFile {
  buffer: Buffer;
  mimeType: SupportedImageMimeType;
  sizeBytes: number;
}

export interface MediaStorageTarget {
  resourceType: string;
  resourceId: string;
}

export interface UploadImageInput {
  file: Express.Multer.File | undefined;
  target: MediaStorageTarget;
}

export type MediaDeliveryType = 'upload' | 'authenticated';

export interface MediaProviderUploadInput {
  buffer: Buffer;
  folder: string;
  publicId: string;
  deliveryType?: MediaDeliveryType;
}

export interface MediaProviderUploadResult {
  providerAssetId: string;
  publicId: string;
  secureUrl: string;
  format: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface MediaUploadResult extends MediaProviderUploadResult {
  mimeType: SupportedImageMimeType;
}

export interface MediaDeleteResult {
  deleted: boolean;
}

export interface MediaProvider {
  uploadImage(
    input: MediaProviderUploadInput,
  ): Promise<MediaProviderUploadResult>;
  deleteImage(
    publicId: string,
    deliveryType?: MediaDeliveryType,
  ): Promise<MediaDeleteResult>;
  createPrivateDownloadUrl(
    publicId: string,
    format: string,
    expiresAt: number,
  ): string;
}

export type MediaProviderOperation = 'upload' | 'delete' | 'sign';

export class MediaProviderError extends Error {
  readonly code = 'MEDIA_PROVIDER_ERROR';

  constructor(readonly operation: MediaProviderOperation) {
    super(`Media storage ${operation} failed`);
    this.name = 'MediaProviderError';
  }
}

export class InvalidMediaStorageTargetError extends Error {
  readonly code = 'INVALID_MEDIA_STORAGE_TARGET';

  constructor() {
    super('Media storage target is invalid');
    this.name = 'InvalidMediaStorageTargetError';
  }
}
