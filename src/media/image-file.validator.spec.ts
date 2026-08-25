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

describe('ImageFileValidator', () => {
  const validator = new ImageFileValidator();

  it.each([
    {
      name: 'JPEG',
      mimeType: 'image/jpeg' as const,
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xdb]),
    },
    {
      name: 'PNG',
      mimeType: 'image/png' as const,
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    },
    {
      name: 'WebP',
      mimeType: 'image/webp' as const,
      buffer: Buffer.from('RIFF0000WEBP', 'ascii'),
    },
  ])('accepts $name content', ({ buffer, mimeType }) => {
    expect(validator.validate(imageFile(buffer, mimeType))).toEqual({
      buffer,
      mimeType,
      sizeBytes: buffer.length,
    });
  });

  it('normalizes the image/jpg alias to image/jpeg', () => {
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xdb]);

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

  it('rejects a declared MIME type that does not match the content', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    expect(() => validator.validate(imageFile(png, 'image/jpeg'))).toThrow(
      'Image MIME type does not match its file content',
    );
  });
});
