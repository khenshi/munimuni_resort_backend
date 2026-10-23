import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { TokenService } from '../src/auth/services/token.service';
import { validateEnvironment } from '../src/config/environment.schema';
import { MediaService } from '../src/media/media.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TINY_VALID_PNG } from './fixtures/images';

describe('Local media delivery (e2e)', () => {
  let app: INestApplication<App>;
  let directory: string;
  let media: MediaService;
  let readToken: string;
  let noPermissionToken: string;
  const findEvidence = jest.fn();

  async function createApp(
    provider: 'local' | 'cloudinary',
  ): Promise<INestApplication<App>> {
    const config = new ConfigService(
      validateEnvironment({
        ...process.env,
        MEDIA_PROVIDER: provider,
        LOCAL_MEDIA_DIRECTORY: directory,
        LOCAL_MEDIA_PUBLIC_ORIGIN: 'http://localhost:3001',
        LOCAL_MEDIA_SIGNING_SECRET:
          'a-dedicated-local-media-signing-secret-with-32-characters',
        LOG_LEVEL: 'silent',
      }),
    );
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService)
      .useValue(config)
      .overrideProvider(PrismaService)
      .useValue({ paymentEvidence: { findUnique: findEvidence } })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .compile();
    const instance = module.createNestApplication();
    configureApp(instance, config);
    await instance.init();
    return instance;
  }

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'munimuni-local-media-e2e-'));
    app = await createApp('local');
    media = app.get(MediaService);
    const tokens = app.get(TokenService);
    const payload = {
      sub: randomUUID(),
      sid: randomUUID(),
      type: 'access' as const,
      role: 'ADMIN',
      mustChangePassword: false,
    };
    readToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['payments:read'],
    });
    noPermissionToken = await tokens.signAccessToken({
      ...payload,
      permissions: [],
    });
  });

  afterAll(async () => {
    await app?.close();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  beforeEach(() => findEvidence.mockReset());

  function file(): Express.Multer.File {
    return {
      buffer: TINY_VALID_PNG,
      mimetype: 'image/png',
    } as Express.Multer.File;
  }

  it('delivers public images with the correct type and cross-origin image headers', async () => {
    const image = await media.uploadImage({
      file: file(),
      target: { resourceType: 'packages', resourceId: randomUUID() },
    });
    const response = await request(app.getHttpServer())
      .get(new URL(image.secureUrl).pathname)
      .expect(200)
      .expect('Content-Type', 'image/png')
      .expect('Cross-Origin-Resource-Policy', 'cross-origin')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect('Cache-Control', 'no-store');
    expect(response.body).toEqual(TINY_VALID_PNG);
    await media.deleteImage(image.publicId);
    await request(app.getHttpServer())
      .get(new URL(image.secureUrl).pathname)
      .expect(404);
  });

  it('issues private proof URLs only after the existing authentication and permission checks', async () => {
    const image = await media.uploadAuthenticatedImage({
      file: file(),
      target: { resourceType: 'refund-proofs', resourceId: randomUUID() },
    });
    const route = `/api/v1/payment-refunds/${randomUUID()}/evidence`;
    findEvidence.mockResolvedValue({
      publicId: image.publicId,
      format: image.format,
    });
    await request(app.getHttpServer()).get(route).expect(401);
    await request(app.getHttpServer())
      .get(route)
      .set('Authorization', `Bearer ${noPermissionToken}`)
      .expect(403);
    expect(findEvidence).not.toHaveBeenCalled();
    const response = await request(app.getHttpServer())
      .get(route)
      .set('Authorization', `Bearer ${readToken}`)
      .expect(200);
    const access = response.body as { url: string; expiresAt: string };
    expect(new Date(access.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const url = new URL(access.url);
    const bytes = await request(app.getHttpServer())
      .get(`${url.pathname}${url.search}`)
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect('Referrer-Policy', 'no-referrer');
    expect(bytes.body).toEqual(TINY_VALID_PNG);
    await request(app.getHttpServer()).get(url.pathname).expect(403);
    await request(app.getHttpServer())
      .get(url.pathname.replace('/private/', '/public/'))
      .expect(404);
    url.searchParams.set('signature', '0'.repeat(64));
    await request(app.getHttpServer())
      .get(`${url.pathname}${url.search}`)
      .expect(403);
  });

  it('rejects traversal, foreign files and malformed private query parameters', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/media/local/public/..%2F..%2F.env')
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/media/local/public/image.svg')
      .expect(404);
    await request(app.getHttpServer())
      .get(
        `/api/v1/media/local/private/${randomUUID()}.png?expires=123&expires=456&signature=invalid`,
      )
      .expect(403);
  });

  it('keeps local file delivery unavailable in the default cloud deployment', async () => {
    const cloud = await createApp('cloudinary');
    try {
      await request(cloud.getHttpServer())
        .get(`/api/v1/media/local/public/${randomUUID()}.png`)
        .expect(404);
      await request(cloud.getHttpServer())
        .get(`/api/v1/media/local/private/${randomUUID()}.png`)
        .expect(404);
    } finally {
      await cloud.close();
    }
  });
});
