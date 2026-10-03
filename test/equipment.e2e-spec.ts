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
  EQUIPMENT_ASSET_EXAMPLE,
  EQUIPMENT_ASSET_LIST_EXAMPLE,
  EQUIPMENT_TYPE_EXAMPLE,
} from '../src/common/http/swagger-success.examples';
import { EquipmentService } from '../src/equipment/equipment.service';

describe('Equipment inventory routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let createdAssetDto: unknown;
  const equipment = {
    createCategory: jest.fn(),
    listCategories: jest.fn(),
    getCategory: jest.fn(),
    updateCategory: jest.fn(),
    createType: jest.fn(),
    listTypes: jest.fn(),
    getType: jest.fn(),
    updateType: jest.fn().mockResolvedValue({
      ...EQUIPMENT_TYPE_EXAMPLE,
      pricingMode: 'PER_INTERVAL',
      rentalPrice: '50.00',
      rentalIntervalMinutes: 3,
    }),
    updateStock: jest.fn().mockResolvedValue(EQUIPMENT_TYPE_EXAMPLE),
    createAsset: jest.fn((_actor: unknown, dto: unknown) => {
      createdAssetDto = dto;
      return Promise.resolve(EQUIPMENT_ASSET_EXAMPLE);
    }),
    listAssets: jest.fn().mockResolvedValue(EQUIPMENT_ASSET_LIST_EXAMPLE),
    getAsset: jest.fn(),
    updateAsset: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(EquipmentService)
      .useValue(equipment)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    createdAssetDto = undefined;
    equipment.listAssets.mockResolvedValue(EQUIPMENT_ASSET_LIST_EXAMPLE);
    equipment.updateStock.mockResolvedValue(EQUIPMENT_TYPE_EXAMPLE);
  });

  it('requires authentication and equipment read permission', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/equipment-assets')
      .expect(401);
    const token = await accessToken(tokens, []);
    await request(app.getHttpServer())
      .get('/api/v1/equipment-assets')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('lists assets with equipment read permission', async () => {
    const token = await accessToken(tokens, ['equipment:read']);
    await request(app.getHttpServer())
      .get('/api/v1/equipment-assets?page=1&limit=20')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect(EQUIPMENT_ASSET_LIST_EXAMPLE);
  });

  it('normalizes an asset code before creation', async () => {
    const token = await accessToken(tokens, ['equipment:create']);
    await request(app.getHttpServer())
      .post('/api/v1/equipment-assets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        equipmentTypeId: EQUIPMENT_TYPE_EXAMPLE.id,
        code: ' kayak-001 ',
      })
      .expect(201);
    expect(createdAssetDto).toEqual({
      equipmentTypeId: EQUIPMENT_TYPE_EXAMPLE.id,
      code: 'KAYAK-001',
      condition: 'GOOD',
      status: 'AVAILABLE',
    });
  });

  it('validates quantity stock before calling the service', async () => {
    const token = await accessToken(tokens, ['equipment:update']);
    await request(app.getHttpServer())
      .patch(`/api/v1/equipment-types/${EQUIPMENT_TYPE_EXAMPLE.id}/stock`)
      .set('Authorization', `Bearer ${token}`)
      .send({ totalQuantity: 3, unavailableQuantity: 4 })
      .expect(400);
    expect(equipment.updateStock).not.toHaveBeenCalled();
  });

  it('accepts custom equipment intervals and rejects zero minutes', async () => {
    const accessToken = await tokens.signAccessToken({
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: 'ADMIN',
      permissions: ['equipment:update'],
      mustChangePassword: false,
    });
    await request(app.getHttpServer())
      .patch(`/api/v1/equipment-types/${EQUIPMENT_TYPE_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        pricingMode: 'PER_INTERVAL',
        rentalPrice: '50.00',
        rentalIntervalMinutes: 3,
      })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/equipment-types/${EQUIPMENT_TYPE_EXAMPLE.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ rentalIntervalMinutes: 0 })
      .expect(400);
  });
  afterAll(async () => app.close());
});

async function accessToken(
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
