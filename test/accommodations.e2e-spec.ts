import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AccommodationsService } from '../src/accommodations/accommodations.service';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import {
  ACCOMMODATION_TYPE_EXAMPLE,
  ACCOMMODATION_TYPE_LIST_EXAMPLE,
  ACCOMMODATION_UNIT_EXAMPLE,
  CREATE_ACCOMMODATION_TYPE_EXAMPLE,
  PUBLIC_ACCOMMODATION_TYPE_LIST_EXAMPLE,
} from '../src/common/http/swagger-success.examples';

describe('Accommodation inventory routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let createdUnitDto: unknown;
  let updatedTypeDto: unknown;
  const accommodations = {
    createAmenity: jest.fn(),
    listAmenities: jest.fn(),
    updateAmenity: jest.fn(),
    createType: jest.fn().mockResolvedValue(CREATE_ACCOMMODATION_TYPE_EXAMPLE),
    listTypes: jest.fn(),
    listPublicTypes: jest.fn(),
    getType: jest.fn(),
    updateType: jest.fn((_actor: unknown, _id: string, dto: unknown) => {
      updatedTypeDto = dto;
      return Promise.resolve({
        ...ACCOMMODATION_TYPE_EXAMPLE,
        generatedUnits: [],
      });
    }),
    deleteUnit: jest.fn().mockResolvedValue(undefined),
    createUnit: jest.fn((_actor: unknown, dto: unknown) => {
      createdUnitDto = dto;
      return Promise.resolve(ACCOMMODATION_UNIT_EXAMPLE);
    }),
    listUnits: jest.fn(),
    getUnit: jest.fn(),
    updateUnit: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(AccommodationsService)
      .useValue(accommodations)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    createdUnitDto = undefined;
    updatedTypeDto = undefined;
    accommodations.listPublicTypes.mockResolvedValue(
      PUBLIC_ACCOMMODATION_TYPE_LIST_EXAMPLE,
    );
    accommodations.listTypes.mockResolvedValue(ACCOMMODATION_TYPE_LIST_EXAMPLE);
  });

  it('allows public access only to the filtered accommodation catalog', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/public/accommodation-types')
      .expect(200)
      .expect(PUBLIC_ACCOMMODATION_TYPE_LIST_EXAMPLE);
    await request(app.getHttpServer())
      .get('/api/v1/accommodation-types')
      .expect(401);
  });

  it.each(['accommodation-types', 'accommodation-units'])(
    'requires and normalizes the deactivation reason for %s',
    async (resource) => {
      const token = await accessToken(tokens, ['accommodations:update']);
      const id = ACCOMMODATION_TYPE_EXAMPLE.id;
      accommodations.updateUnit.mockResolvedValue(ACCOMMODATION_UNIT_EXAMPLE);
      for (const reason of [undefined, '   ']) {
        await request(app.getHttpServer())
          .patch(`/api/v1/${resource}/${id}`)
          .set('Authorization', `Bearer ${token}`)
          .send({ status: 'INACTIVE', reason })
          .expect(400);
      }
      const update =
        resource === 'accommodation-types'
          ? accommodations.updateType
          : accommodations.updateUnit;
      expect(update).not.toHaveBeenCalled();
      await request(app.getHttpServer())
        .patch(`/api/v1/${resource}/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'INACTIVE', reason: '  Scheduled repairs  ' })
        .expect(200);
      expect(update).toHaveBeenCalledWith(
        expect.anything(),
        id,
        { status: 'INACTIVE', reason: 'Scheduled repairs' },
        expect.anything(),
      );
    },
  );

  it('enforces accommodation permissions', async () => {
    const token = await accessToken(tokens, []);
    await request(app.getHttpServer())
      .get('/api/v1/accommodation-types')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('lists staff inventory with read permission', async () => {
    const token = await accessToken(tokens, ['accommodations:read']);
    await request(app.getHttpServer())
      .get('/api/v1/accommodation-types?page=1&limit=20')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect(ACCOMMODATION_TYPE_LIST_EXAMPLE);
  });

  it('normalizes a unit code before creating a unit', async () => {
    const token = await accessToken(tokens, ['accommodations:create']);
    await request(app.getHttpServer())
      .post('/api/v1/accommodation-units')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accommodationTypeId: ACCOMMODATION_TYPE_EXAMPLE.id,
        code: ' d-01 ',
        name: 'Deluxe Room 1',
      })
      .expect(201)
      .expect(ACCOMMODATION_UNIT_EXAMPLE);

    expect(accommodations.createUnit).toHaveBeenCalledTimes(1);
    expect(createdUnitDto).toEqual({
      accommodationTypeId: ACCOMMODATION_TYPE_EXAMPLE.id,
      code: 'D-01',
      name: 'Deluxe Room 1',
      status: 'ACTIVE',
    });
  });

  it('rejects invalid accommodation capacity before calling the service', async () => {
    const token = await accessToken(tokens, ['accommodations:create']);
    await request(app.getHttpServer())
      .post('/api/v1/accommodation-types')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Invalid Room', maxGuests: 0 })
      .expect(400);
    expect(accommodations.createType).not.toHaveBeenCalled();
  });

  it('normalizes generated unit prefixes and passes the provisioning contract', async () => {
    const token = await accessToken(tokens, ['accommodations:create']);
    await request(app.getHttpServer())
      .post('/api/v1/accommodation-types')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Deluxe Room',
        maxGuests: 4,
        status: 'ACTIVE',
        amenityIds: [],
        unitGeneration: { count: 2, codePrefix: ' dlx ' },
      })
      .expect(201)
      .expect(CREATE_ACCOMMODATION_TYPE_EXAMPLE);

    expect(accommodations.createType).toHaveBeenCalledWith(
      expect.anything(),
      {
        name: 'Deluxe Room',
        maxGuests: 4,
        status: 'ACTIVE',
        amenityIds: [],
        unitGeneration: { count: 2, codePrefix: 'DLX' },
      },
      expect.anything(),
    );
  });

  it('normalizes edit-time provisioning and passes the target contract', async () => {
    const token = await accessToken(tokens, ['accommodations:update']);
    await request(app.getHttpServer())
      .patch(`/api/v1/accommodation-types/${ACCOMMODATION_TYPE_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        unitProvisioning: { targetCount: 5, codePrefix: ' dlx ' },
      })
      .expect(200);

    expect(accommodations.updateType).toHaveBeenCalledTimes(1);
    expect(updatedTypeDto).toEqual({
      unitProvisioning: { targetCount: 5, codePrefix: 'DLX' },
    });
  });

  it('deletes an inactive accommodation unit with update permission', async () => {
    const token = await accessToken(tokens, ['accommodations:update']);
    await request(app.getHttpServer())
      .delete(`/api/v1/accommodation-units/${ACCOMMODATION_UNIT_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    expect(accommodations.deleteUnit).toHaveBeenCalledWith(
      expect.anything(),
      ACCOMMODATION_UNIT_EXAMPLE.id,
      expect.anything(),
    );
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
