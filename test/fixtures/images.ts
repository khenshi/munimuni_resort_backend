export const TINY_VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

export const MALFORMED_IMAGE = Buffer.from('not an image');

export function oversizedJpeg(maximumSizeBytes: number): Buffer {
  const buffer = Buffer.alloc(maximumSizeBytes + 1);
  buffer.set([0xff, 0xd8, 0xff]);
  return buffer;
}
