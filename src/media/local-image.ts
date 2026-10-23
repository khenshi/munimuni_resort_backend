import { ImageFileValidator } from './image-file.validator';

const JPEG_FRAME_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

export interface LocalImage {
  buffer: Buffer;
  format: 'jpg' | 'png' | 'webp';
  width: number;
  height: number;
}

export function prepareLocalImage(
  buffer: Buffer,
  validator: ImageFileValidator,
): LocalImage {
  const mimetype =
    buffer[0] === 0xff
      ? 'image/jpeg'
      : buffer[0] === 0x89
        ? 'image/png'
        : 'image/webp';
  validator.validate({ buffer, mimetype } as Express.Multer.File);

  if (mimetype === 'image/png') return preparePng(buffer);
  if (mimetype === 'image/jpeg') return prepareJpeg(buffer);
  return prepareWebp(buffer);
}

function preparePng(buffer: Buffer): LocalImage {
  const chunks = [buffer.subarray(0, 8)];
  let offset = 8;
  while (offset < buffer.length) {
    const end = offset + buffer.readUInt32BE(offset) + 12;
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (
      type[0] === type[0].toUpperCase() ||
      ['tRNS', 'acTL', 'fcTL', 'fdAT'].includes(type)
    ) {
      chunks.push(buffer.subarray(offset, end));
    }
    offset = end;
  }
  return {
    buffer: Buffer.concat(chunks),
    format: 'png',
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function prepareJpeg(buffer: Buffer): LocalImage {
  const chunks = [buffer.subarray(0, 2)];
  let offset = 2;
  let width = 0;
  let height = 0;
  while (offset < buffer.length) {
    const start = offset;
    while (buffer[offset] === 0xff) offset += 1;
    const marker = buffer[offset++];
    if (
      marker === 0xd9 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      chunks.push(buffer.subarray(start, offset));
      continue;
    }
    const end = offset + buffer.readUInt16BE(offset);
    if (JPEG_FRAME_MARKERS.has(marker)) {
      height = buffer.readUInt16BE(offset + 3);
      width = buffer.readUInt16BE(offset + 5);
    }
    if (
      marker === 0xee &&
      end - offset === 14 &&
      buffer.toString('ascii', offset + 2, offset + 7) === 'Adobe'
    ) {
      chunks.push(buffer.subarray(start, end));
    } else if (
      marker === 0xe0 &&
      end - offset >= 16 &&
      buffer.toString('ascii', offset + 2, offset + 7) === 'JFIF\0'
    ) {
      const header = Buffer.from(buffer.subarray(start, offset + 16));
      header.writeUInt16BE(16, offset - start);
      header[offset - start + 14] = 0;
      header[offset - start + 15] = 0;
      chunks.push(header);
    } else if (!(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) {
      chunks.push(buffer.subarray(start, end));
    }
    offset = end;
    if (marker === 0xda) {
      const scanStart = offset;
      while (offset < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const markerStart = offset;
        while (buffer[offset] === 0xff) offset += 1;
        const nextMarker = buffer[offset];
        if (nextMarker === 0x00 || (nextMarker >= 0xd0 && nextMarker <= 0xd7)) {
          offset += 1;
          continue;
        }
        chunks.push(buffer.subarray(scanStart, markerStart));
        offset = markerStart;
        break;
      }
    }
  }
  return { buffer: Buffer.concat(chunks), format: 'jpg', width, height };
}

function prepareWebp(buffer: Buffer): LocalImage {
  const chunks: Buffer[] = [];
  let offset = 12;
  let width = 0;
  let height = 0;
  while (offset < buffer.length) {
    const type = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    const end = dataOffset + size + (size % 2);
    if (['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF'].includes(type)) {
      const chunk = Buffer.from(buffer.subarray(offset, end));
      if (type === 'VP8X' && size === 10) {
        chunk[8] &= ~(0x20 | 0x08 | 0x04);
        width = chunk.readUIntLE(12, 3) + 1;
        height = chunk.readUIntLE(15, 3) + 1;
      } else if (!width && type === 'VP8 ' && size >= 10) {
        width = buffer.readUInt16LE(dataOffset + 6) & 0x3fff;
        height = buffer.readUInt16LE(dataOffset + 8) & 0x3fff;
      } else if (!width && type === 'VP8L' && size >= 5) {
        const bits = buffer.readUInt32LE(dataOffset + 1);
        width = (bits & 0x3fff) + 1;
        height = ((bits >>> 14) & 0x3fff) + 1;
      }
      chunks.push(chunk);
    }
    offset = end;
  }
  if (!width || !height) throw new Error('Image dimensions are unavailable');
  const header = Buffer.from(buffer.subarray(0, 12));
  header.writeUInt32LE(
    chunks.reduce((size, chunk) => size + chunk.length, 4),
    4,
  );
  return {
    buffer: Buffer.concat([header, ...chunks]),
    format: 'webp',
    width,
    height,
  };
}
