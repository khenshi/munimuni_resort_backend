import { BadRequestException, Injectable } from '@nestjs/common';
import {
  MAX_IMAGE_SIZE_BYTES,
  SupportedImageMimeType,
  ValidatedImageFile,
} from './media.types';

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

@Injectable()
export class ImageFileValidator {
  validate(file: Express.Multer.File | undefined): ValidatedImageFile {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
      throw new BadRequestException('Image file is required');
    }

    if (file.buffer.length > MAX_IMAGE_SIZE_BYTES) {
      throw new BadRequestException('Image file must not exceed 5 MB');
    }

    const detectedMimeType = this.detectMimeType(file.buffer);

    if (!detectedMimeType) {
      throw new BadRequestException(
        'Image file must contain valid JPEG, PNG, or WebP content',
      );
    }

    if (!this.declaredMimeTypeMatches(file.mimetype, detectedMimeType)) {
      throw new BadRequestException(
        'Image MIME type does not match its file content',
      );
    }

    return {
      buffer: file.buffer,
      mimeType: detectedMimeType,
      sizeBytes: file.buffer.length,
    };
  }

  private detectMimeType(buffer: Buffer): SupportedImageMimeType | null {
    if (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    ) {
      return 'image/jpeg';
    }

    if (
      buffer.length >= PNG_SIGNATURE.length &&
      buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
    ) {
      return 'image/png';
    }

    if (
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }

    return null;
  }

  private declaredMimeTypeMatches(
    declaredMimeType: string,
    detectedMimeType: SupportedImageMimeType,
  ): boolean {
    const normalized = declaredMimeType.trim().toLowerCase();

    return (
      normalized === detectedMimeType ||
      (normalized === 'image/jpg' && detectedMimeType === 'image/jpeg')
    );
  }
}
