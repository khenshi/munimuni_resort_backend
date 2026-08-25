import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import { ImageFileValidator } from './image-file.validator';
import { InvalidMediaStorageTargetError, MEDIA_PROVIDER } from './media.types';
import type {
  MediaDeleteResult,
  MediaProvider,
  MediaStorageTarget,
  MediaUploadResult,
  UploadImageInput,
} from './media.types';

const SAFE_RESOURCE_TYPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_RESOURCE_ID = /^[A-Za-z0-9]+(?:[A-Za-z0-9_-]*[A-Za-z0-9])?$/;

@Injectable()
export class MediaService {
  constructor(
    @Inject(MEDIA_PROVIDER) private readonly provider: MediaProvider,
    private readonly fileValidator: ImageFileValidator,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async uploadImage(input: UploadImageInput): Promise<MediaUploadResult> {
    const file = this.fileValidator.validate(input.file);
    const folder = this.buildFolder(input.target);
    const uploaded = await this.provider.uploadImage({
      buffer: file.buffer,
      folder,
      publicId: randomUUID(),
    });

    return { ...uploaded, mimeType: file.mimeType };
  }

  deleteImage(publicId: string): Promise<MediaDeleteResult> {
    if (!publicId.trim()) {
      throw new InvalidMediaStorageTargetError();
    }

    return this.provider.deleteImage(publicId);
  }

  private buildFolder(target: MediaStorageTarget): string {
    if (
      !SAFE_RESOURCE_TYPE.test(target.resourceType) ||
      !SAFE_RESOURCE_ID.test(target.resourceId)
    ) {
      throw new InvalidMediaStorageTargetError();
    }

    const environment = this.config.getOrThrow('NODE_ENV', { infer: true });
    return `munimuni/${environment}/${target.resourceType}/${target.resourceId}`;
  }
}
