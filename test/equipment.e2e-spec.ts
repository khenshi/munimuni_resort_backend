import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import {
  EQUIPMENT_ASSET_EXAMPLE,
  EQUIPMENT_ASSET_LIST_EXAMPLE,
  CREATE_EQUIPMENT_TYPE_EXAMPLE,
  EQUIPMENT_TYPE_EXAMPLE,
} from '../src/common/http/swagger-success.examples';
import { EquipmentService } from '../src/equipment/equipment.service';

describe('Equipment inventory routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let createdAssetDto: unknown;
  const equipment = {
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
    equipment.createType.mockResolvedValue(CREATE_EQUIPMENT_TYPE_EXAMPLE);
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
    await request(app.getHttpServer())
      .get(`/api/v1/equipment-types/${EQUIPMENT_TYPE_EXAMPLE.id}`)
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

  it.each(['PER_USE', 'PER_HOUR', 'PER_DAY', 'PER_INTERVAL'])(
    'creates a rental type with required %s pricing and no rental toggle',
    async (pricingMode) => {
      const token = await accessToken(tokens, ['equipment:create']);
      const response = await request(app.getHttpServer())
        .post('/api/v1/equipment-types')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Kayak',
          trackingMode: 'INDIVIDUAL',
          rentalPrice: '50.00',
          pricingMode,
          ...(pricingMode === 'PER_INTERVAL'
            ? { rentalIntervalMinutes: 3 }
            : {}),
        })
        .expect(201);
      expect(response.body).not.toHaveProperty('isRentable');
      expect(response.body).not.toHaveProperty('category');
      expect(response.body).not.toHaveProperty('categoryId');
      expect(response.body).toHaveProperty(
        'rentalPrice',
        EQUIPMENT_TYPE_EXAMPLE.rentalPrice,
      );
    },
  );

  it('passes initial stock and generated asset options through type creation', async () => {
    const token = await accessToken(tokens, ['equipment:create']);
    await request(app.getHttpServer())
      .post('/api/v1/equipment-types')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Life Vest',
        trackingMode: 'QUANTITY',
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
        initialStock: { totalQuantity: 10, unavailableQuantity: 2 },
      })
      .expect(201);
    expect(equipment.createType).toHaveBeenCalledWith(
      expect.anything(),
      {
        name: 'Life Vest',
        trackingMode: 'QUANTITY',
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
        initialStock: { totalQuantity: 10, unavailableQuantity: 2 },
      },
      expect.anything(),
    );

    await request(app.getHttpServer())
      .post('/api/v1/equipment-types')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Kayak',
        trackingMode: 'INDIVIDUAL',
        rentalPrice: '350.00',
        pricingMode: 'PER_HOUR',
        assetGeneration: { count: 2, codePrefix: ' kayak ' },
      })
      .expect(201);
    expect(equipment.createType).toHaveBeenLastCalledWith(
      expect.anything(),
      {
        name: 'Kayak',
        trackingMode: 'INDIVIDUAL',
        rentalPrice: '350.00',
        pricingMode: 'PER_HOUR',
        assetGeneration: { count: 2, codePrefix: 'KAYAK' },
      },
      expect.anything(),
    );
  });

  it('rejects initial stock and asset generation on the wrong tracking mode', async () => {
    const token = await accessToken(tokens, ['equipment:create']);
    await request(app.getHttpServer())
      .post('/api/v1/equipment-types')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Kayak',
        trackingMode: 'INDIVIDUAL',
        rentalPrice: '350.00',
        pricingMode: 'PER_HOUR',
        initialStock: { totalQuantity: 2 },
      })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/equipment-types')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Life Vest',
        trackingMode: 'QUANTITY',
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
        assetGeneration: { count: 2, codePrefix: 'VEST' },
      })
      .expect(400);
    expect(equipment.createType).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'missing price', fields: { pricingMode: 'PER_USE' } },
    { name: 'missing pricing mode', fields: { rentalPrice: '50.00' } },
    {
      name: 'zero price',
      fields: { rentalPrice: '0.00', pricingMode: 'PER_USE' },
    },
    {
      name: 'removed rental toggle',
      fields: {
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
        isRentable: false,
      },
    },
  ])('rejects $name before catalog creation', async ({ fields }) => {
    const token = await accessToken(tokens, ['equipment:create']);
    await request(app.getHttpServer())
      .post('/api/v1/equipment-types')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Kayak',
        trackingMode: 'INDIVIDUAL',
        ...fields,
      })
      .expect(400);
    expect(equipment.createType).not.toHaveBeenCalled();
  });

  it.each([
    { isRentable: false, status: 'INACTIVE' },
    { rentalPrice: null },
    { pricingMode: null },
  ])(
    'rejects removed toggle and null pricing on partial updates: %j',
    async (fields) => {
      const token = await accessToken(tokens, ['equipment:update']);
      await request(app.getHttpServer())
        .patch(`/api/v1/equipment-types/${EQUIPMENT_TYPE_EXAMPLE.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send(fields)
        .expect(400);
      expect(equipment.updateType).not.toHaveBeenCalled();
    },
  );

  it('rejects removed categoryId inputs for type creation, update and filtering', async () => {
    const token = await accessToken(tokens, [
      'equipment:create',
      'equipment:update',
      'equipment:read',
    ]);
    const auth = `Bearer ${token}`;
    const categoryId = 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38';
    await request(app.getHttpServer())
      .post('/api/v1/equipment-types')
      .set('Authorization', auth)
      .send({
        name: 'Kayak',
        trackingMode: 'INDIVIDUAL',
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
        categoryId,
      })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/api/v1/equipment-types/${EQUIPMENT_TYPE_EXAMPLE.id}`)
      .set('Authorization', auth)
      .send({ name: 'Kayak', categoryId })
      .expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/equipment-types?categoryId=${categoryId}`)
      .set('Authorization', auth)
      .expect(400);
    expect(equipment.createType).not.toHaveBeenCalled();
    expect(equipment.updateType).not.toHaveBeenCalled();
    expect(equipment.listTypes).not.toHaveBeenCalled();
  });

  it('removes category endpoints while retaining type and asset permissions', async () => {
    const token = await accessToken(tokens, [
      'equipment:create',
      'equipment:update',
      'equipment:read',
    ]);
    const auth = `Bearer ${token}`;
    await request(app.getHttpServer())
      .get('/api/v1/equipment-categories')
      .set('Authorization', auth)
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/v1/equipment-categories')
      .set('Authorization', auth)
      .send({ name: 'Water' })
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/equipment-categories/${EQUIPMENT_TYPE_EXAMPLE.id}`)
      .set('Authorization', auth)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/equipment-categories/${EQUIPMENT_TYPE_EXAMPLE.id}`)
      .set('Authorization', auth)
      .send({ isActive: false })
      .expect(404);
  });

  it('documents required rental pricing and omits the removed toggle', () => {
    const document = cleanupOpenApiDoc(
      SwaggerModule.createDocument(app, {
        openapi: '3.0.0',
        info: { title: 'Test', version: '1' },
        paths: {},
      }),
    );
    const schemas = document.components?.schemas;
    expect(schemas?.CreateEquipmentTypeDto).toHaveProperty(
      'required',
      expect.arrayContaining(['rentalPrice', 'pricingMode']),
    );
    const responseSchema =
      document.paths['/api/v1/equipment-types/{id}'].get?.responses['200'];
    expect(responseSchema).toHaveProperty(
      'content.application/json.schema.$ref',
    );
    const responseRef = (
      responseSchema as {
        content: Record<string, { schema: { $ref: string } }>;
      }
    ).content['application/json'].schema.$ref;
    const responseName = responseRef.replace('#/components/schemas/', '');
    expect(schemas?.[responseName]).toHaveProperty(
      'required',
      expect.arrayContaining(['rentalPrice', 'pricingMode']),
    );
    expect(schemas?.CreateEquipmentTypeDto).not.toHaveProperty(
      'properties.isRentable',
    );
    expect(schemas?.UpdateEquipmentTypeDto).not.toHaveProperty(
      'properties.isRentable',
    );
    expect(schemas?.CreateEquipmentTypeDto).not.toHaveProperty(
      'properties.categoryId',
    );
    expect(schemas?.UpdateEquipmentTypeDto).not.toHaveProperty(
      'properties.categoryId',
    );
    expect(schemas?.[responseName]).not.toHaveProperty('properties.category');
    expect(schemas?.[responseName]).not.toHaveProperty('properties.categoryId');
    expect(
      Object.keys(document.paths).filter((path) =>
        path.includes('equipment-categories'),
      ),
    ).toEqual([]);
    expect(
      Object.keys(schemas ?? {}).filter((name) =>
        name.includes('EquipmentCategor'),
      ),
    ).toEqual([]);
    expect(schemas?.[responseName]).not.toHaveProperty('properties.isRentable');
    expect(document.paths['/api/v1/equipment-types'].post?.tags).toContain(
      'Rental Equipment Types',
    );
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
