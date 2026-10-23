import { mediaImageResponseSchema } from './media.dto';
import {
  isSupportedMediaUrl,
  redactPrivateMediaUrl,
  serializeMediaRequest,
} from './media-url';

describe('local media URL boundaries', () => {
  it.each([
    'https://images.example.com/photo.png',
    'http://localhost:3001/photo.png',
    'http://127.0.0.1:3001/photo.png',
    'http://[::1]:3001/photo.png',
  ])('accepts a supported image URL %s', (url) => {
    expect(isSupportedMediaUrl(url)).toBe(true);
    expect(mediaImageResponseSchema.shape.url.parse(url)).toBe(url);
  });

  it.each([
    'not-a-url',
    'http://images.example.com/photo.png',
    'http://localhost.example.com/photo.png',
    'http://localhost@evil.example/photo.png',
    'http://user:password@localhost/photo.png',
    'ftp://localhost/photo.png',
  ])('rejects an unsafe image URL %s', (url) => {
    expect(isSupportedMediaUrl(url)).toBe(false);
    expect(mediaImageResponseSchema.shape.url.safeParse(url).success).toBe(
      false,
    );
  });

  it('redacts private URL capabilities from logging without modifying the incoming request', () => {
    const url =
      '/api/v1/media/local/private/image.png?expires=1234567890&signature=private-capability';
    const req = {
      method: 'GET',
      url,
      query: { expires: '1234567890', signature: 'private-capability' },
    };
    expect(redactPrivateMediaUrl(url)).toBe(
      '/api/v1/media/local/private/image.png?[Redacted]',
    );
    expect(JSON.stringify(serializeMediaRequest(req))).not.toContain(
      'private-capability',
    );
    expect(serializeMediaRequest(req).query).toBe('[Redacted]');
    expect(req.url).toBe(url);
  });

  it('preserves ordinary request logging', () => {
    const req = {
      method: 'GET',
      url: '/api/v1/packages?page=2',
      query: { page: '2' },
    };
    expect(serializeMediaRequest(req)).toEqual(req);
    expect(redactPrivateMediaUrl(undefined)).toBeUndefined();
  });

  it('redacts case-insensitive private routes and referrer headers without retaining raw requests', () => {
    const url =
      '/api/v1/MEDIA/LOCAL/PRIVATE/image.png?signature=private-capability';
    const req = {
      url,
      headers: { referer: `http://localhost:3001${url}` },
      raw: { url },
    };
    expect(JSON.stringify(serializeMediaRequest(req))).not.toContain(
      'private-capability',
    );
    expect(serializeMediaRequest(req)).not.toHaveProperty('raw');
    expect(req.headers.referer).toContain('private-capability');
  });
});
