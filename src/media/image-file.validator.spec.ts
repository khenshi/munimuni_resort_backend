import { BadRequestException } from '@nestjs/common';
import { ImageFileValidator } from './image-file.validator';
import { MAX_IMAGE_SIZE_BYTES } from './media.types';

function imageFile(buffer: Buffer, mimetype: string): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'image',
    encoding: '7bit',
    mimetype,
    size: buffer.length,
    buffer,
  } as Express.Multer.File;
}

function validJpeg(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01,
    0x01, 0x11, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f,
    0x00, 0x00, 0xff, 0xd9,
  ]);
}

function validPng(): Buffer {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
}

function validWebp(): Buffer {
  const buffer = Buffer.alloc(26);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WEBP', 8, 'ascii');
  buffer.write('VP8L', 12, 'ascii');
  buffer.writeUInt32LE(5, 16);
  buffer.set([0x2f, 0x00, 0x00, 0x00, 0x00], 20);
  return buffer;
}

describe('ImageFileValidator', () => {
  const validator = new ImageFileValidator();

  it.each([
    {
      name: 'JPEG',
      mimeType: 'image/jpeg' as const,
      buffer: validJpeg(),
    },
    {
      name: 'PNG',
      mimeType: 'image/png' as const,
      buffer: validPng(),
    },
    {
      name: 'WebP',
      mimeType: 'image/webp' as const,
      buffer: validWebp(),
    },
  ])('accepts $name content', ({ buffer, mimeType }) => {
    expect(validator.validate(imageFile(buffer, mimeType))).toEqual({
      buffer,
      mimeType,
      sizeBytes: buffer.length,
    });
  });

  it('normalizes the image/jpg alias to image/jpeg', () => {
    const buffer = validJpeg();

    expect(validator.validate(imageFile(buffer, 'image/jpg')).mimeType).toBe(
      'image/jpeg',
    );
  });

  it('rejects a missing or empty file', () => {
    expect(() => validator.validate(undefined)).toThrow(BadRequestException);
    expect(() =>
      validator.validate(imageFile(Buffer.alloc(0), 'image/png')),
    ).toThrow('Image file is required');
  });

  it('rejects files larger than 5 MB based on the actual buffer', () => {
    const buffer = Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1);
    buffer.set([0xff, 0xd8, 0xff]);

    expect(() => validator.validate(imageFile(buffer, 'image/jpeg'))).toThrow(
      'Image file must not exceed 5 MB',
    );
  });

  it('rejects unsupported content even when the declared MIME type is allowed', () => {
    expect(() =>
      validator.validate(imageFile(Buffer.from('not an image'), 'image/png')),
    ).toThrow('Image file must contain valid JPEG, PNG, or WebP content');
  });

  it.each([
    ['JPEG', Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg'],
    [
      'PNG',
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      'image/png',
    ],
    ['WebP', Buffer.from('RIFF0000WEBP', 'ascii'), 'image/webp'],
  ])('rejects truncated %s content', (_name, buffer, mimeType) => {
    expect(() => validator.validate(imageFile(buffer, mimeType))).toThrow(
      'Image file must contain valid JPEG, PNG, or WebP content',
    );
  });

  it('rejects a PNG with a corrupted chunk CRC', () => {
    const buffer = validPng();
    buffer[29] ^= 0x01;

    expect(() => validator.validate(imageFile(buffer, 'image/png'))).toThrow(
      'Image file must contain valid JPEG, PNG, or WebP content',
    );
  });

  it('rejects a declared MIME type that does not match the content', () => {
    const png = validPng();

    expect(() => validator.validate(imageFile(png, 'image/jpeg'))).toThrow(
      'Image MIME type does not match its file content',
    );
  });
});
