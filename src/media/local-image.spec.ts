import { ImageFileValidator } from './image-file.validator';
import { prepareLocalImage } from './local-image';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const jpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01,
  0x11, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00,
  0xff, 0xd9,
]);

function pngText(): Buffer {
  const payload = Buffer.from('tEXtComment\0private-camera-location');
  const chunk = Buffer.alloc(payload.length + 8);
  chunk.writeUInt32BE(payload.length - 4, 0);
  payload.copy(chunk, 4);
  let crc = 0xffffffff;
  for (const byte of payload) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4);
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
}

function webpChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(8 + data.length + (data.length % 2));
  chunk.write(type, 0, 'ascii');
  chunk.writeUInt32LE(data.length, 4);
  data.copy(chunk, 8);
  return chunk;
}

describe('local image preparation', () => {
  const validator = new ImageFileValidator();

  it('removes PNG ancillary metadata while preserving image bytes and dimensions', () => {
    const result = prepareLocalImage(pngText(), validator);
    expect(result).toEqual({ buffer: png, format: 'png', width: 1, height: 1 });
    expect(
      validator.validate({
        buffer: result.buffer,
        mimetype: 'image/png',
      } as Express.Multer.File),
    ).toBeDefined();
  });

  it('removes JPEG EXIF/application metadata while preserving the image stream', () => {
    const metadata = Buffer.from('Exif\0\0private-camera-location');
    const header = Buffer.from([0xff, 0xe1, 0, metadata.length + 2]);
    const result = prepareLocalImage(
      Buffer.concat([jpeg.subarray(0, 2), header, metadata, jpeg.subarray(2)]),
      validator,
    );
    expect(result).toEqual({
      buffer: jpeg,
      format: 'jpg',
      width: 1,
      height: 1,
    });
    expect(
      validator.validate({
        buffer: result.buffer,
        mimetype: 'image/jpeg',
      } as Express.Multer.File),
    ).toBeDefined();
  });

  it('retains the standardized Adobe JPEG color-transform marker', () => {
    const adobe = Buffer.from([
      0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 2,
    ]);
    const image = Buffer.concat([jpeg.subarray(0, 2), adobe, jpeg.subarray(2)]);
    expect(prepareLocalImage(image, validator).buffer).toEqual(image);
  });

  it('removes WebP EXIF/XMP/profile chunks, repairs container flags, and retains dimensions', () => {
    const extended = Buffer.alloc(10);
    extended[0] = 0x20 | 0x08 | 0x04;
    extended.writeUIntLE(319, 4, 3);
    extended.writeUIntLE(239, 7, 3);
    const lossless = Buffer.alloc(5);
    lossless[0] = 0x2f;
    lossless.writeUInt32LE(319 | (239 << 14), 1);
    const chunks = [
      webpChunk('VP8X', extended),
      webpChunk('VP8L', lossless),
      webpChunk('EXIF', Buffer.from('private-camera-location')),
      webpChunk('XMP ', Buffer.from('private-author')),
      webpChunk('ICCP', Buffer.from('private-profile')),
    ];
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(
      4 + chunks.reduce((sum, chunk) => sum + chunk.length, 0),
      4,
    );
    header.write('WEBP', 8, 'ascii');
    const result = prepareLocalImage(
      Buffer.concat([header, ...chunks]),
      validator,
    );
    expect(result).toMatchObject({ format: 'webp', width: 320, height: 240 });
    expect(result.buffer.toString('ascii')).not.toContain('private-');
    expect(result.buffer[20]).toBe(0);
    expect(
      validator.validate({
        buffer: result.buffer,
        mimetype: 'image/webp',
      } as Express.Multer.File),
    ).toBeDefined();
  });

  it('extracts dimensions from simple lossless WebP without an extended header', () => {
    const data = Buffer.from([0x2f, 0, 0, 0, 0]);
    const header = Buffer.from('RIFF\0\0\0\0WEBP', 'ascii');
    const chunk = webpChunk('VP8L', data);
    header.writeUInt32LE(4 + chunk.length, 4);
    expect(
      prepareLocalImage(Buffer.concat([header, chunk]), validator),
    ).toMatchObject({ format: 'webp', width: 1, height: 1 });
  });

  it('retains validation for malformed and unsupported uploads', () => {
    expect(() =>
      prepareLocalImage(Buffer.from('not an image'), validator),
    ).toThrow();
  });
});
