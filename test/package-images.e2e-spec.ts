import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuditService } from '../src/audit/audit.service';
import { TokenService } from '../src/auth/services/token.service';
import { ImageFileValidator } from '../src/media/image-file.validator';
import { MediaService } from '../src/media/media.service';
import {
  MAX_IMAGE_SIZE_BYTES,
  MediaProviderError,
} from '../src/media/media.types';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  MALFORMED_IMAGE,
  oversizedJpeg,
  TINY_VALID_PNG,
} from './fixtures/images';

const packageId = 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38';
const firstImageId = '37d80af8-0542-45c8-a8c3-ea4bcba47725';
const secondImageId = '748e96f3-f52a-4ea0-90b8-51e2ff658f87';

type StoredImage = {
  id: string;
  packageId: string;
  providerAssetId: string;
  publicId: string;
  secureUrl: string;
  format: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  altText: string | null;
  position: number;
  isCover: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type UpdateManyImageData = {
  position?: { increment: number };
  isCover?: boolean;
};

type UpdateImageData = {
  altText?: string | null;
  position?: number;
  isCover?: boolean;
};

describe('Package image routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const images: StoredImage[] = [];
  const validator = new ImageFileValidator();
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const media = {
    uploadImage: jest.fn(
      ({ file }: { file: Express.Multer.File | undefined }) => {
        const validated = validator.validate(file);
        const sequence = images.length + 1;
        return Promise.resolve({
          providerAssetId: `asset-${sequence}`,
          publicId: `munimuni/test/packages/${packageId}/image-${sequence}`,
          secureUrl: `https://res.cloudinary.com/test/image/upload/image-${sequence}.png`,
          format: 'png',
          mimeType: validated.mimeType,
          width: 1,
          height: 1,
          sizeBytes: validated.sizeBytes,
        });
      },
    ),
    deleteImage: jest.fn().mockResolvedValue({ deleted: true }),
  };
  const database = createDatabase(images);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(PrismaService)
      .useValue(database)
      .overrideProvider(MediaService)
      .useValue(media)
      .overrideProvider(AuditService)
      .useValue(audit)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    images.splice(0, images.length);
    jest.clearAllMocks();
    media.deleteImage.mockResolvedValue({ deleted: true });
    audit.record.mockResolvedValue(undefined);
  });

  it('requires authentication and packages:update permission', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/packages/${packageId}/images`)
      .attach('file', TINY_VALID_PNG, {
        filename: 'package.png',
        contentType: 'image/png',
      })
      .expect(401);

    const token = await accessToken(tokens, ['packages:read']);
    await request(app.getHttpServer())
      .post(`/api/v1/packages/${packageId}/images`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', TINY_VALID_PNG, {
        filename: 'package.png',
        contentType: 'image/png',
      })
      .expect(403);
  });

  it('accepts one multipart image and rejects malformed content', async () => {
    const token = await accessToken(tokens, ['packages:update']);
    const uploaded = await request(app.getHttpServer())
      .post(`/api/v1/packages/${packageId}/images`)
      .set('Authorization', `Bearer ${token}`)
      .field('altText', 'Pool-facing family room')
      .attach('file', TINY_VALID_PNG, {
        filename: 'package.png',
        contentType: 'image/png',
      })
      .expect(201);

    expect(uploaded.body).toEqual({
      id: firstImageId,
      url: 'https://res.cloudinary.com/test/image/upload/image-1.png',
      width: 1,
      height: 1,
      format: 'png',
      altText: 'Pool-facing family room',
      position: 0,
      isCover: true,
    });
    expect(uploaded.body).not.toHaveProperty('publicId');
    expect(uploaded.body).not.toHaveProperty('providerAssetId');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'package.image_uploaded' }),
      database,
    );

    await request(app.getHttpServer())
      .post(`/api/v1/packages/${packageId}/images`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', MALFORMED_IMAGE, {
        filename: 'bad.png',
        contentType: 'image/png',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/packages/${packageId}/images`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', oversizedJpeg(MAX_IMAGE_SIZE_BYTES), {
        filename: 'oversized.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);
  });

  it('returns a sanitized 502 when the mocked provider rejects upload', async () => {
    const token = await accessToken(tokens, ['packages:update']);
    media.uploadImage.mockRejectedValueOnce(new MediaProviderError('upload'));

    const response = await request(app.getHttpServer())
      .post(`/api/v1/packages/${packageId}/images`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', TINY_VALID_PNG, {
        filename: 'package.png',
        contentType: 'image/png',
      })
      .expect(502);

    expect(response.body).toEqual({
      statusCode: 502,
      message: 'Media storage upload failed',
      error: 'Bad Gateway',
    });
    expect(database.packageImage.create).not.toHaveBeenCalled();
    expect(media.deleteImage).not.toHaveBeenCalled();
    expect(JSON.stringify(response.body)).not.toContain('Cloudinary');
  });

  it('attempts provider cleanup when saving fails and tolerates cleanup failure', async () => {
    const token = await accessToken(tokens, ['packages:update']);
    database.packageImage.create.mockRejectedValueOnce(
      new Error('database save failed'),
    );
    media.deleteImage.mockRejectedValueOnce(new MediaProviderError('delete'));

    const response = await request(app.getHttpServer())
      .post(`/api/v1/packages/${packageId}/images`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', TINY_VALID_PNG, {
        filename: 'package.png',
        contentType: 'image/png',
      })
      .expect(500);

    expect(media.deleteImage).toHaveBeenCalledWith(
      `munimuni/test/packages/${packageId}/image-1`,
    );
    expect(images).toHaveLength(0);
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(JSON.stringify(response.body)).not.toContain('image-1');
  });

  it('updates, reorders, and deletes package images', async () => {
    const token = await accessToken(tokens, ['packages:update']);
    await uploadImage(token, 'First image');
    await uploadImage(token, 'Second image');

    await request(app.getHttpServer())
      .patch(`/api/v1/packages/${packageId}/images/${secondImageId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ altText: 'New cover', isCover: true })
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual(
          expect.objectContaining({
            id: secondImageId,
            altText: 'New cover',
            isCover: true,
          }),
        );
      });

    await request(app.getHttpServer())
      .put(`/api/v1/packages/${packageId}/images/order`)
      .set('Authorization', `Bearer ${token}`)
      .send({ imageIds: [secondImageId, firstImageId] })
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          images: [
            expect.objectContaining({ id: secondImageId }),
            expect.objectContaining({ id: firstImageId }),
          ],
        });
      });

    await request(app.getHttpServer())
      .delete(`/api/v1/packages/${packageId}/images/${secondImageId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    expect(images).toHaveLength(1);
    expect(images[0]).toEqual(
      expect.objectContaining({
        id: firstImageId,
        position: 0,
        isCover: true,
      }),
    );
    expect(media.deleteImage).toHaveBeenCalledWith(
      `munimuni/test/packages/${packageId}/image-2`,
    );
  });

  async function uploadImage(token: string, altText: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/packages/${packageId}/images`)
      .set('Authorization', `Bearer ${token}`)
      .field('altText', altText)
      .attach('file', TINY_VALID_PNG, {
        filename: 'package.png',
        contentType: 'image/png',
      })
      .expect(201);
  }

  afterAll(async () => app.close());
});

function createDatabase(images: StoredImage[]) {
  const packageModel = {
    findUnique: jest.fn(({ where }: { where: { id: string } }) =>
      where.id === packageId
        ? Promise.resolve({
            id: packageId,
            _count: { images: images.length },
          })
        : Promise.resolve(null),
    ),
  };
  const packageImage = {
    findMany: jest.fn(() =>
      Promise.resolve(
        [...images].sort(
          (left, right) =>
            left.position - right.position || left.id.localeCompare(right.id),
        ),
      ),
    ),
    findFirst: jest.fn(
      ({ where }: { where: { id: string; packageId: string } }) =>
        Promise.resolve(
          images.find(
            (image) =>
              image.id === where.id && image.packageId === where.packageId,
          ) ?? null,
        ),
    ),
    create: jest.fn(({ data }: { data: Omit<StoredImage, 'id'> }) => {
      const image = {
        ...data,
        id: images.length === 0 ? firstImageId : secondImageId,
        createdAt: new Date('2026-08-27T08:00:00.000Z'),
        updatedAt: new Date('2026-08-27T08:00:00.000Z'),
      };
      images.push(image);
      return Promise.resolve(image);
    }),
    updateMany: jest.fn(
      ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: UpdateManyImageData;
      }) => {
        let count = 0;
        for (const image of images) {
          if (image.packageId !== where.packageId) continue;
          if (where.isCover === true && !image.isCover) continue;
          if (
            typeof where.id === 'object' &&
            where.id !== null &&
            'not' in where.id &&
            image.id === where.id.not
          ) {
            continue;
          }
          if (typeof data.position?.increment === 'number') {
            image.position += data.position.increment;
          }
          if (typeof data.isCover === 'boolean') {
            image.isCover = data.isCover;
          }
          count += 1;
        }
        return Promise.resolve({ count });
      },
    ),
    update: jest.fn(
      ({ where, data }: { where: { id: string }; data: UpdateImageData }) => {
        const image = images.find((candidate) => candidate.id === where.id);
        if (!image) throw new Error('Image not found');
        if (data.altText !== undefined) image.altText = data.altText;
        if (data.isCover !== undefined) image.isCover = data.isCover;
        if (data.position !== undefined) image.position = data.position;
        image.updatedAt = new Date('2026-08-27T09:00:00.000Z');
        return Promise.resolve(image);
      },
    ),
    delete: jest.fn(({ where }: { where: { id: string } }) => {
      const index = images.findIndex((image) => image.id === where.id);
      if (index < 0) throw new Error('Image not found');
      return Promise.resolve(images.splice(index, 1)[0]);
    }),
  };
  type FakeDatabase = {
    package: typeof packageModel;
    packageImage: typeof packageImage;
    $transaction(
      operation: (transaction: FakeDatabase) => unknown,
    ): Promise<unknown>;
  };
  const database: FakeDatabase = {
    package: packageModel,
    packageImage,
    $transaction(operation): Promise<unknown> {
      return Promise.resolve(operation(database));
    },
  };
  return database;
}

function accessToken(
  tokens: TokenService,
  permissions: string[],
): Promise<string> {
  return tokens.signAccessToken({
    sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    type: 'access',
    role: 'ADMIN',
    permissions,
    mustChangePassword: false,
  });
}
