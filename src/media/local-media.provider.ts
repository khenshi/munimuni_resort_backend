import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Environment } from '../config/environment.schema';
import { ImageFileValidator } from './image-file.validator';
import { prepareLocalImage } from './local-image';
import {
  MAX_IMAGE_SIZE_BYTES,
  MediaDeleteResult,
  MediaDeliveryType,
  MediaProvider,
  MediaProviderError,
  MediaProviderUploadInput,
  MediaProviderUploadResult,
} from './media.types';

const LOCAL_FILE =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(jpg|png|webp)$/;
const MIME_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} as const;
const PRIVATE_URL_TTL_SECONDS = 300;

@Injectable()
export class LocalMediaProvider implements MediaProvider, OnModuleInit {
  private root: string | undefined;
  private readonly baseUrl: string;
  private readonly signingSecret: string;

  constructor(
    private readonly config: ConfigService<Environment, true>,
    private readonly validator: ImageFileValidator,
  ) {
    const origin = config.getOrThrow('LOCAL_MEDIA_PUBLIC_ORIGIN', {
      infer: true,
    });
    const prefix = config
      .getOrThrow('API_PREFIX', { infer: true })
      .replace(/^\/+|\/+$/g, '');
    this.baseUrl = `${origin}/${prefix}/media/local`;
    this.signingSecret = config.getOrThrow('LOCAL_MEDIA_SIGNING_SECRET', {
      infer: true,
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      const configuredRoot = this.config.getOrThrow('LOCAL_MEDIA_DIRECTORY', {
        infer: true,
      });
      await mkdir(configuredRoot, { recursive: true, mode: 0o700 });
      const entry = await lstat(configuredRoot);
      if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error();
      this.root = await realpath(configuredRoot);
      for (const delivery of ['upload', 'authenticated'] as const) {
        const directory = this.directory(delivery);
        await mkdir(directory, { mode: 0o700 }).catch((error: unknown) => {
          if (!hasCode(error, 'EEXIST')) throw error;
        });
        await this.assertDirectory(directory);
        const probe = join(directory, `.${randomUUID()}.probe`);
        const handle = await open(probe, 'wx', 0o600);
        await handle.close();
        await unlink(probe);
      }
    } catch {
      this.root = undefined;
      throw new Error(
        'Local media storage is unavailable; check its configured directory and permissions',
      );
    }
  }

  async uploadImage(
    input: MediaProviderUploadInput,
  ): Promise<MediaProviderUploadResult> {
    const delivery = input.deliveryType ?? 'upload';
    let temporaryPath: string | undefined;
    let publishedPath: string | undefined;
    let published = false;
    try {
      const image = prepareLocalImage(input.buffer, this.validator);
      const file = `${input.publicId}.${image.format}`;
      this.parseFile(file);
      const directory = this.directory(delivery);
      await this.assertDirectory(directory);
      temporaryPath = join(directory, `.${randomUUID()}.upload`);
      publishedPath = join(directory, file);
      const handle = await open(temporaryPath, 'wx', 0o600);
      try {
        await handle.writeFile(image.buffer);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await link(temporaryPath, publishedPath);
      published = true;
      await unlink(temporaryPath);
      temporaryPath = undefined;
      return {
        providerAssetId: `local-${input.publicId}`,
        publicId: `local/${file}`,
        secureUrl: this.fileUrl(delivery, file),
        format: image.format,
        width: image.width,
        height: image.height,
        sizeBytes: image.buffer.length,
      };
    } catch {
      if (published && publishedPath)
        await unlink(publishedPath).catch(() => undefined);
      throw new MediaProviderError('upload');
    } finally {
      if (temporaryPath) await unlink(temporaryPath).catch(() => undefined);
    }
  }

  async deleteImage(
    publicId: string,
    delivery: MediaDeliveryType = 'upload',
  ): Promise<MediaDeleteResult> {
    try {
      const file = this.fileFromPublicId(publicId);
      const directory = this.directory(delivery);
      await this.assertDirectory(directory);
      const path = join(directory, file);
      const entry = await lstat(path);
      if (!entry.isFile() || entry.isSymbolicLink()) throw new Error();
      await unlink(path);
      return { deleted: true };
    } catch (error) {
      if (hasCode(error, 'ENOENT')) return { deleted: false };
      throw new MediaProviderError('delete');
    }
  }

  createPrivateDownloadUrl(
    publicId: string,
    format: string,
    expiresAt: number,
  ): string {
    try {
      const file = this.fileFromPublicId(publicId);
      if (this.parseFile(file) !== format || !this.validExpiry(expiresAt))
        throw new Error();
      const url = new URL(this.fileUrl('authenticated', file));
      url.searchParams.set('expires', String(expiresAt));
      url.searchParams.set('signature', this.signature(file, expiresAt));
      return url.toString();
    } catch {
      throw new MediaProviderError('sign');
    }
  }

  verifyPrivateAccess(
    file: string,
    expires: unknown,
    signature: unknown,
  ): void {
    if (
      typeof expires !== 'string' ||
      !/^\d{10}$/.test(expires) ||
      typeof signature !== 'string' ||
      !/^[a-f0-9]{64}$/.test(signature)
    )
      throw new ForbiddenException(
        'Private media access is invalid or expired',
      );
    const expiry = Number(expires);
    if (!this.validExpiry(expiry))
      throw new ForbiddenException(
        'Private media access is invalid or expired',
      );
    const expected = Buffer.from(this.signature(file, expiry), 'hex');
    if (!timingSafeEqual(Buffer.from(signature, 'hex'), expected)) {
      throw new ForbiddenException(
        'Private media access is invalid or expired',
      );
    }
  }

  async openImage(
    file: string,
    delivery: MediaDeliveryType,
  ): Promise<StreamableFile> {
    try {
      const format = this.parseFile(file);
      const directory = this.directory(delivery);
      await this.assertDirectory(directory);
      const handle = await open(
        join(directory, file),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const entry = await handle.stat();
        if (
          !entry.isFile() ||
          entry.size <= 0 ||
          entry.size > MAX_IMAGE_SIZE_BYTES
        )
          throw new Error();
        return new StreamableFile(handle.createReadStream(), {
          type: MIME_TYPES[format],
          length: entry.size,
          disposition: 'inline',
        });
      } catch (error) {
        await handle.close();
        throw error;
      }
    } catch (error) {
      if (
        hasCode(error, 'ENOENT') ||
        hasCode(error, 'ELOOP') ||
        error instanceof InvalidLocalFileError
      ) {
        throw new NotFoundException('Media file not found');
      }
      throw new ServiceUnavailableException(
        'Local media storage is unavailable',
      );
    }
  }

  private parseFile(file: string): keyof typeof MIME_TYPES {
    const match = LOCAL_FILE.exec(file);
    if (!match) throw new InvalidLocalFileError();
    return match[1] as keyof typeof MIME_TYPES;
  }

  private fileFromPublicId(publicId: string): string {
    if (!publicId.startsWith('local/')) throw new InvalidLocalFileError();
    const file = publicId.slice(6);
    this.parseFile(file);
    return file;
  }

  private directory(delivery: MediaDeliveryType): string {
    if (!this.root || !['upload', 'authenticated'].includes(delivery))
      throw new Error();
    return join(this.root, delivery === 'upload' ? 'public' : 'private');
  }

  private async assertDirectory(directory: string): Promise<void> {
    try {
      const entry = await lstat(directory);
      if (
        !entry.isDirectory() ||
        entry.isSymbolicLink() ||
        (await realpath(directory)) !== directory
      )
        throw new Error();
    } catch {
      throw new Error('Local media directory is unavailable');
    }
  }

  private fileUrl(delivery: MediaDeliveryType, file: string): string {
    return `${this.baseUrl}/${delivery === 'upload' ? 'public' : 'private'}/${file}`;
  }

  private signature(file: string, expiresAt: number): string {
    return createHmac('sha256', this.signingSecret)
      .update(`local-private-media-v1\n${file}\n${expiresAt}`)
      .digest('hex');
  }

  private validExpiry(expiry: number): boolean {
    const now = Math.floor(Date.now() / 1000);
    return (
      Number.isSafeInteger(expiry) &&
      expiry > now &&
      expiry <= now + PRIVATE_URL_TTL_SECONDS
    );
  }
}

class InvalidLocalFileError extends Error {}

function hasCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}
