import { BadRequestException, Injectable } from '@nestjs/common';
import {
  MAX_IMAGE_SIZE_BYTES,
  SupportedImageMimeType,
  ValidatedImageFile,
} from './media.types';

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const JPEG_START_OF_FRAME_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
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
    if (this.isStructurallyValidJpeg(buffer)) {
      return 'image/jpeg';
    }

    if (this.isStructurallyValidPng(buffer)) {
      return 'image/png';
    }

    if (this.isStructurallyValidWebp(buffer)) {
      return 'image/webp';
    }

    return null;
  }

  private isStructurallyValidJpeg(buffer: Buffer): boolean {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
      return false;
    }

    let offset = 2;
    let hasStartOfFrame = false;
    let hasScan = false;

    while (offset < buffer.length) {
      if (buffer[offset] !== 0xff) {
        return false;
      }

      while (offset < buffer.length && buffer[offset] === 0xff) {
        offset += 1;
      }

      if (offset >= buffer.length) {
        return false;
      }

      const marker = buffer[offset];
      offset += 1;

      if (marker === 0xd9) {
        return hasStartOfFrame && hasScan && offset === buffer.length;
      }

      if (marker === 0x00 || marker === 0xd8) {
        return false;
      }

      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }

      if (offset + 2 > buffer.length) {
        return false;
      }

      const segmentLength = buffer.readUInt16BE(offset);
      const segmentEnd = offset + segmentLength;

      if (segmentLength < 2 || segmentEnd > buffer.length) {
        return false;
      }

      if (JPEG_START_OF_FRAME_MARKERS.has(marker)) {
        if (
          segmentLength < 8 ||
          buffer.readUInt16BE(offset + 3) === 0 ||
          buffer.readUInt16BE(offset + 5) === 0
        ) {
          return false;
        }

        hasStartOfFrame = true;
      }

      if (marker !== 0xda) {
        offset = segmentEnd;
        continue;
      }

      if (!hasStartOfFrame || segmentLength < 6) {
        return false;
      }

      hasScan = true;
      offset = segmentEnd;

      let foundNextMarker = false;
      while (offset < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset += 1;
          continue;
        }

        const markerStart = offset;
        while (offset < buffer.length && buffer[offset] === 0xff) {
          offset += 1;
        }

        if (offset >= buffer.length) {
          return false;
        }

        const scanMarker = buffer[offset];
        if (scanMarker === 0x00 || (scanMarker >= 0xd0 && scanMarker <= 0xd7)) {
          offset += 1;
          continue;
        }

        offset = markerStart;
        foundNextMarker = true;
        break;
      }

      if (!foundNextMarker) {
        return false;
      }
    }

    return false;
  }

  private isStructurallyValidPng(buffer: Buffer): boolean {
    if (
      buffer.length < PNG_SIGNATURE.length + 12 ||
      !buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
    ) {
      return false;
    }

    let offset = PNG_SIGNATURE.length;
    let hasHeader = false;
    let hasImageData = false;

    while (offset + 12 <= buffer.length) {
      const dataLength = buffer.readUInt32BE(offset);
      const typeOffset = offset + 4;
      const dataOffset = typeOffset + 4;
      const dataEnd = dataOffset + dataLength;
      const chunkEnd = dataEnd + 4;

      if (dataEnd < dataOffset || chunkEnd > buffer.length) {
        return false;
      }

      const chunkType = buffer.toString('ascii', typeOffset, dataOffset);
      if (!this.hasValidPngCrc(buffer, typeOffset, dataEnd)) {
        return false;
      }

      if (!hasHeader) {
        if (
          chunkType !== 'IHDR' ||
          dataLength !== 13 ||
          !this.hasValidPngHeader(buffer, dataOffset)
        ) {
          return false;
        }

        hasHeader = true;
      } else if (chunkType === 'IHDR') {
        return false;
      }

      if (chunkType === 'IDAT' && dataLength > 0) {
        hasImageData = true;
      }

      if (chunkType === 'IEND') {
        return dataLength === 0 && hasImageData && chunkEnd === buffer.length;
      }

      offset = chunkEnd;
    }

    return false;
  }

  private hasValidPngHeader(buffer: Buffer, offset: number): boolean {
    const width = buffer.readUInt32BE(offset);
    const height = buffer.readUInt32BE(offset + 4);
    const bitDepth = buffer[offset + 8];
    const colorType = buffer[offset + 9];
    const allowedBitDepths: Record<number, readonly number[]> = {
      0: [1, 2, 4, 8, 16],
      2: [8, 16],
      3: [1, 2, 4, 8],
      4: [8, 16],
      6: [8, 16],
    };

    return (
      width > 0 &&
      height > 0 &&
      allowedBitDepths[colorType]?.includes(bitDepth) === true &&
      buffer[offset + 10] === 0 &&
      buffer[offset + 11] === 0 &&
      (buffer[offset + 12] === 0 || buffer[offset + 12] === 1)
    );
  }

  private hasValidPngCrc(
    buffer: Buffer,
    typeOffset: number,
    dataEnd: number,
  ): boolean {
    let crc = 0xffffffff;

    for (let index = typeOffset; index < dataEnd; index += 1) {
      crc ^= buffer[index];

      for (let bit = 0; bit < 8; bit += 1) {
        crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
    }

    const expected = buffer.readUInt32BE(dataEnd);
    return (crc ^ 0xffffffff) >>> 0 === expected;
  }

  private isStructurallyValidWebp(buffer: Buffer): boolean {
    if (
      buffer.length < 20 ||
      buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WEBP' ||
      buffer.readUInt32LE(4) !== buffer.length - 8
    ) {
      return false;
    }

    let offset = 12;
    let hasImageData = false;

    while (offset + 8 <= buffer.length) {
      const chunkType = buffer.toString('ascii', offset, offset + 4);
      const dataLength = buffer.readUInt32LE(offset + 4);
      const dataOffset = offset + 8;
      const dataEnd = dataOffset + dataLength;
      const chunkEnd = dataEnd + (dataLength % 2);

      if (dataEnd < dataOffset || chunkEnd > buffer.length) {
        return false;
      }

      if (chunkType === 'VP8 ') {
        hasImageData = this.hasValidVp8Header(buffer, dataOffset, dataLength);
      } else if (chunkType === 'VP8L') {
        hasImageData = this.hasValidVp8lHeader(buffer, dataOffset, dataLength);
      } else if (chunkType === 'ANMF') {
        hasImageData = hasImageData || dataLength >= 16;
      }

      offset = chunkEnd;
    }

    return hasImageData && offset === buffer.length;
  }

  private hasValidVp8Header(
    buffer: Buffer,
    offset: number,
    length: number,
  ): boolean {
    return (
      length >= 10 &&
      buffer[offset + 3] === 0x9d &&
      buffer[offset + 4] === 0x01 &&
      buffer[offset + 5] === 0x2a &&
      (buffer.readUInt16LE(offset + 6) & 0x3fff) > 0 &&
      (buffer.readUInt16LE(offset + 8) & 0x3fff) > 0
    );
  }

  private hasValidVp8lHeader(
    buffer: Buffer,
    offset: number,
    length: number,
  ): boolean {
    return (
      length >= 5 &&
      buffer[offset] === 0x2f &&
      (buffer[offset + 4] & 0xe0) === 0
    );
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
