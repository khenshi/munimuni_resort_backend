import { ConfigService } from '@nestjs/config';
import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer as consumeBuffer } from 'node:stream/consumers';
import { Environment } from '../config/environment.schema';
import { ImageFileValidator } from './image-file.validator';
import { LocalMediaProvider } from './local-media.provider';
import { MediaProviderError } from './media.types';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

describe('LocalMediaProvider filesystem and access boundaries', () => {
  let root: string;
  let provider: LocalMediaProvider;

  function createProvider(directory = root): LocalMediaProvider {
    const config = new ConfigService<Environment, true>({
      LOCAL_MEDIA_DIRECTORY: directory,
      LOCAL_MEDIA_PUBLIC_ORIGIN: 'http://localhost:3001',
      LOCAL_MEDIA_SIGNING_SECRET:
        'a-dedicated-private-media-secret-at-least-32-characters',
      API_PREFIX: 'api/v1',
    });
    return new LocalMediaProvider(config, new ImageFileValidator());
  }

  async function upload(
    deliveryType: 'upload' | 'authenticated' = 'upload',
    id = randomUUID(),
  ) {
    return provider.uploadImage({
      buffer: png,
      folder: 'munimuni/test/packages/package-1',
      publicId: id,
      deliveryType,
    });
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'munimuni-local-media-'));
    provider = createProvider();
    await provider.onModuleInit();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await rm(root, { recursive: true, force: true });
  });

  it('persists image metadata and bytes across provider recreation', async () => {
    const image = await upload();
    const file = image.publicId.slice(6);
    expect(image).toMatchObject({
      secureUrl: `http://localhost:3001/api/v1/media/local/public/${file}`,
      format: 'png',
      width: 1,
      height: 1,
      sizeBytes: png.length,
    });
    expect(await readFile(join(root, 'public', file))).toEqual(png);
    const restarted = createProvider();
    await restarted.onModuleInit();
    expect(
      await consumeBuffer(
        (await restarted.openImage(file, 'upload')).getStream(),
      ),
    ).toEqual(png);
    expect(await readdir(join(root, 'private'))).toEqual([]);
  });

  it('keeps private bytes out of public delivery and signs expiring proof access', async () => {
    const image = await upload('authenticated');
    const file = image.publicId.slice(6);
    await expect(provider.openImage(file, 'upload')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const url = new URL(
      provider.createPrivateDownloadUrl(
        image.publicId,
        image.format,
        Math.floor(Date.now() / 1000) + 300,
      ),
    );
    provider.verifyPrivateAccess(
      file,
      url.searchParams.get('expires'),
      url.searchParams.get('signature'),
    );
    expect(
      await consumeBuffer(
        (await provider.openImage(file, 'authenticated')).getStream(),
      ),
    ).toEqual(png);
    expect(image.secureUrl).not.toContain('signature');
    expect(await readdir(join(root, 'public'))).toEqual([]);
  });

  it('rejects modified, expired, cross-file and cross-format capabilities', async () => {
    const image = await upload('authenticated');
    const file = image.publicId.slice(6);
    const expiry = Math.floor(Date.now() / 1000) + 300;
    const url = new URL(
      provider.createPrivateDownloadUrl(image.publicId, 'png', expiry),
    );
    const signature = url.searchParams.get('signature');
    for (const [target, expires, token] of [
      [file, String(expiry), '0'.repeat(64)],
      [file, String(expiry - 1), signature],
      [`${randomUUID()}.png`, String(expiry), signature],
      [file.replace('.png', '.jpg'), String(expiry), signature],
      [file, String(expiry + 1), signature],
      [file, [String(expiry)], signature],
      [file, String(expiry), [signature]],
    ]) {
      expect(() =>
        provider.verifyPrivateAccess(String(target), expires, token),
      ).toThrow(ForbiddenException);
    }
    jest.useFakeTimers().setSystemTime(expiry * 1000);
    expect(() =>
      provider.verifyPrivateAccess(file, String(expiry), signature),
    ).toThrow(ForbiddenException);
  });

  it('bounds signed URLs and rejects mismatched formats or foreign identifiers', () => {
    const expiry = Math.floor(Date.now() / 1000) + 300;
    const publicId = `local/${randomUUID()}.png`;
    expect(() =>
      provider.createPrivateDownloadUrl(publicId, 'jpg', expiry),
    ).toThrow(MediaProviderError);
    expect(() =>
      provider.createPrivateDownloadUrl(publicId, 'png', expiry + 1),
    ).toThrow(MediaProviderError);
    expect(() =>
      provider.createPrivateDownloadUrl('cloudinary/image', 'png', expiry),
    ).toThrow(MediaProviderError);
  });

  it('never overwrites an existing asset and removes failed-upload staging files', async () => {
    const id = randomUUID();
    const image = await upload('upload', id);
    await expect(upload('upload', id)).rejects.toEqual(
      new MediaProviderError('upload'),
    );
    expect(await readdir(join(root, 'public'))).toEqual([
      image.publicId.slice(6),
    ]);
    expect(
      await readFile(join(root, 'public', image.publicId.slice(6))),
    ).toEqual(png);
  });

  it('deletes only its selected delivery namespace and treats missing files idempotently', async () => {
    const image = await upload('authenticated');
    expect(await provider.deleteImage(image.publicId)).toEqual({
      deleted: false,
    });
    expect(await provider.deleteImage(image.publicId, 'authenticated')).toEqual(
      { deleted: true },
    );
    expect(await provider.deleteImage(image.publicId, 'authenticated')).toEqual(
      { deleted: false },
    );
  });

  it('fails closed when a storage directory is unavailable', async () => {
    const image = await upload();
    await rm(join(root, 'public'), { recursive: true });
    await expect(provider.deleteImage(image.publicId)).rejects.toEqual(
      new MediaProviderError('delete'),
    );
    await expect(
      provider.openImage(image.publicId.slice(6), 'upload'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(upload()).rejects.toEqual(new MediaProviderError('upload'));
  });

  it.each([
    '../secret.png',
    '..%2Fsecret.png',
    'local/../secret.png',
    'image.svg',
    `${randomUUID()}.png/../secret`,
  ])('rejects an unsafe file target %s', async (file) => {
    await expect(provider.openImage(file, 'upload')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(provider.deleteImage(`local/${file}`)).rejects.toEqual(
      new MediaProviderError('delete'),
    );
  });

  it('rejects symbolic-link assets rather than reading or deleting their targets', async () => {
    const target = join(root, 'secret');
    await writeFile(target, 'private data');
    const file = `${randomUUID()}.png`;
    await symlink(target, join(root, 'public', file));
    await expect(provider.openImage(file, 'upload')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(provider.deleteImage(`local/${file}`)).rejects.toEqual(
      new MediaProviderError('delete'),
    );
    expect(await readFile(target, 'utf8')).toBe('private data');
  });

  it('rejects symbolic-link storage directories at startup without exposing paths', async () => {
    const directory = join(root, 'symlink-root');
    await symlink(join(root, 'private'), directory);
    await expect(createProvider(directory).onModuleInit()).rejects.toThrow(
      'Local media storage is unavailable',
    );
    await expect(createProvider(directory).onModuleInit()).rejects.not.toThrow(
      root,
    );
  });
});
