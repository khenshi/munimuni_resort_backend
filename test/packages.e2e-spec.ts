import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import {
  PACKAGE_EXAMPLE,
  PACKAGE_LIST_EXAMPLE,
  PUBLIC_PACKAGE_EXAMPLE,
  PUBLIC_PACKAGE_LIST_EXAMPLE,
} from '../src/common/http/swagger-success.examples';
import { PublicPackageResponseDto } from '../src/packages/dto/packages.dto';
import { PackagesService } from '../src/packages/packages.service';
import { PackagePriceRulesService } from '../src/packages/package-price-rules.service';

describe('Staff package routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let createdDto: unknown;
  const rules = {
    list: jest.fn().mockResolvedValue({ data: [] }),
    create: jest.fn(),
    update: jest.fn(),
  };
  const packages = {
    create: jest.fn((_actor: unknown, dto: unknown) => {
      createdDto = dto;
      return Promise.resolve({
        ...PACKAGE_EXAMPLE,
        name: 'Basic Day Tour',
        slug: 'basic-day-tour',
        type: 'DAY_TOUR',
        pricingMode: 'PER_PERSON',
        basePrice: '250.00',
        includedGuests: null,
        maxGuests: null,
        requirements: [],
        inclusions: [],
      });
    }),
    findAll: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    findPublic: jest.fn(),
    findPublicBySlug: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(PackagePriceRulesService)
      .useValue(rules)
      .overrideProvider(PackagesService)
      .useValue(packages)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    createdDto = undefined;
    packages.findAll.mockResolvedValue(PACKAGE_LIST_EXAMPLE);
    packages.findOne.mockResolvedValue(PACKAGE_EXAMPLE);
    packages.update.mockResolvedValue(PACKAGE_EXAMPLE);
    packages.findPublic.mockResolvedValue(PUBLIC_PACKAGE_LIST_EXAMPLE);
    packages.findPublicBySlug.mockResolvedValue(PUBLIC_PACKAGE_EXAMPLE);
  });

  it('requires authentication and package permissions', async () => {
    await request(app.getHttpServer()).get('/api/v1/packages').expect(401);

    const token = await accessToken(tokens, []);
    await request(app.getHttpServer())
      .get('/api/v1/packages')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('protects nested price-rule routes with package permissions', async () => {
    const path = `/api/v1/packages/${PACKAGE_EXAMPLE.id}/price-rules`;
    await request(app.getHttpServer()).get(path).expect(401);
    const read = await accessToken(tokens, ['packages:read']);
    await request(app.getHttpServer())
      .get(path)
      .set('Authorization', `Bearer ${read}`)
      .expect(200)
      .expect({ data: [] });
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${read}`)
      .send({})
      .expect(403);
    const write = await accessToken(tokens, ['packages:update']);
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${write}`)
      .send({
        name: 'Sunday',
        unit: 'PER_GUEST',
        amount: '250.00',
        kind: 'WEEKDAY',
      })
      .expect(400);
    expect(rules.create).not.toHaveBeenCalled();
  });

  it('lists packages with read permission', async () => {
    const token = await accessToken(tokens, ['packages:read']);
    await request(app.getHttpServer())
      .get('/api/v1/packages?type=OVERNIGHT&page=1&limit=20')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect(PACKAGE_LIST_EXAMPLE);
  });

  it('requires and normalizes the package deactivation reason', async () => {
    const token = await accessToken(tokens, ['packages:update']);
    for (const reason of [undefined, '   ']) {
      await request(app.getHttpServer())
        .patch(`/api/v1/packages/${PACKAGE_EXAMPLE.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'INACTIVE', reason })
        .expect(400);
    }
    expect(packages.update).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .patch(`/api/v1/packages/${PACKAGE_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'INACTIVE', reason: '  Seasonal closure  ' })
      .expect(200);
    expect(packages.update).toHaveBeenCalledWith(
      expect.anything(),
      PACKAGE_EXAMPLE.id,
      { status: 'INACTIVE', reason: 'Seasonal closure' },
      expect.anything(),
    );
  });

  it('creates a normalized entrance-only day tour', async () => {
    const token = await accessToken(tokens, ['packages:create']);
    await request(app.getHttpServer())
      .post('/api/v1/packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Basic Day Tour',
        slug: 'BASIC-DAY-TOUR',
        type: 'DAY_TOUR',
        pricingMode: 'PER_PERSON',
        basePrice: '250.00',
      })
      .expect(201);

    expect(createdDto).toEqual({
      name: 'Basic Day Tour',
      slug: 'basic-day-tour',
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
      basePrice: '250.00',
      status: 'DRAFT',
      requirements: [],
      inclusions: [],
    });
  });

  it('accepts accommodation requirements for a fixed day tour', async () => {
    const token = await accessToken(tokens, ['packages:create']);
    const accommodationTypeId = 'ce56cc18-9272-490c-900a-c459db55fef5';
    await request(app.getHttpServer())
      .post('/api/v1/packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Family Cottage Day Tour',
        slug: 'family-cottage-day-tour',
        type: 'DAY_TOUR',
        pricingMode: 'FIXED',
        basePrice: '3500.00',
        includedGuests: 10,
        requirements: [{ accommodationTypeId, quantity: 1 }],
        inclusions: ['Use of one cottage'],
      })
      .expect(201);

    expect(createdDto).toEqual(
      expect.objectContaining({
        requirements: [{ accommodationTypeId, quantity: 1 }],
        inclusions: ['Use of one cottage'],
      }),
    );
  });

  it('rejects invalid overnight composition before the service', async () => {
    const token = await accessToken(tokens, ['packages:create']);
    await request(app.getHttpServer())
      .post('/api/v1/packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Invalid Overnight',
        slug: 'invalid-overnight',
        type: 'OVERNIGHT',
        pricingMode: 'PER_PERSON',
        basePrice: '5000.00',
        maxGuests: 4,
      })
      .expect(400);
    expect(packages.create).not.toHaveBeenCalled();
  });

  it('rejects an overnight package capacity above 100', async () => {
    const token = await accessToken(tokens, ['packages:create']);
    await request(app.getHttpServer())
      .post('/api/v1/packages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Oversized Overnight',
        slug: 'oversized-overnight',
        type: 'OVERNIGHT',
        pricingMode: 'FIXED',
        basePrice: '5000.00',
        maxGuests: 101,
      })
      .expect(400);
    expect(packages.create).not.toHaveBeenCalled();
  });

  it('exposes active packages without authentication', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/public/packages?type=OVERNIGHT&page=1&limit=20')
      .expect(200)
      .expect(PUBLIC_PACKAGE_LIST_EXAMPLE);

    expect(packages.findPublic).toHaveBeenCalledWith({
      type: 'OVERNIGHT',
      page: 1,
      limit: 20,
    });
  });

  it('normalizes the slug for public package details', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/public/packages/FAMILY-OVERNIGHT-PACKAGE')
      .expect(200)
      .expect(PUBLIC_PACKAGE_EXAMPLE);

    expect(packages.findPublicBySlug).toHaveBeenCalledWith(
      'family-overnight-package',
    );
  });

  it('exposes accommodation fallback data when package images are empty', async () => {
    const fallbackPackage = {
      ...PUBLIC_PACKAGE_EXAMPLE,
      images: [],
    };
    packages.findPublicBySlug.mockResolvedValue(fallbackPackage);

    const response = await request(app.getHttpServer())
      .get('/api/v1/public/packages/FAMILY-OVERNIGHT-PACKAGE')
      .expect(200);
    const body = PublicPackageResponseDto.schema.parse(response.body);

    expect(body.images).toEqual([]);
    expect(body.requirements[0]?.accommodationType.images[0]).toEqual(
      expect.objectContaining({ position: 0, isCover: true }),
    );
    expect(
      body.requirements[0]?.accommodationType.images[0],
    ).not.toHaveProperty('providerAssetId');
    expect(
      body.requirements[0]?.accommodationType.images[0],
    ).not.toHaveProperty('publicId');
  });

  afterAll(async () => app.close());
});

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
