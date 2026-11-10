import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { ConflictException, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import {
  HOUSEKEEPING_MATERIAL_EXAMPLE,
  HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
} from '../src/housekeeping-inventory/housekeeping-inventory.examples';
import { HousekeepingInventoryService } from '../src/housekeeping-inventory/housekeeping-inventory.service';

describe('Housekeeping material routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const inventory = {
    listMaterials: jest.fn(),
    getMaterial: jest.fn(),
    createMaterial: jest.fn(),
    updateMaterial: jest.fn(),
    listMovements: jest.fn(),
    listBalances: jest.fn(),
    listLocations: jest.fn(),
    getMovement: jest.fn(),
    createMovement: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(HousekeepingInventoryService)
      .useValue(inventory)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    inventory.listMaterials.mockResolvedValue({
      data: [HOUSEKEEPING_MATERIAL_EXAMPLE],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    inventory.getMaterial.mockResolvedValue(HOUSEKEEPING_MATERIAL_EXAMPLE);
    inventory.createMaterial.mockResolvedValue(HOUSEKEEPING_MATERIAL_EXAMPLE);
    inventory.updateMaterial.mockResolvedValue(HOUSEKEEPING_MATERIAL_EXAMPLE);
    inventory.listMovements.mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    inventory.listBalances.mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    inventory.getMovement.mockResolvedValue(
      HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
    );
    inventory.createMovement.mockResolvedValue(
      HOUSEKEEPING_MATERIAL_MOVEMENT_EXAMPLE,
    );
  });

  const token = (permissions: string[]) =>
    tokens.signAccessToken({
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role: 'HOUSEKEEPING',
      mustChangePassword: false,
      permissions,
    });

  it('accepts creator-name and task filters for movement listing', async () => {
    const read = await token(['housekeeping-inventory:read']);
    const housekeepingTaskId = 'a6b4b1c3-1ebf-4f5f-9d4c-018d6dcfef6a';

    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/material-movements')
      .query({
        housekeepingTaskId,
        createdByName: '  Juan Dela Cruz  ',
      })
      .set('Authorization', `Bearer ${read}`)
      .expect(200);

    expect(inventory.listMovements).toHaveBeenCalledWith(
      expect.objectContaining({
        housekeepingTaskId,
        createdByName: 'Juan Dela Cruz',
        page: 1,
        limit: 20,
      }),
    );
  });

  it('lists positive balances for task and processing queues', async () => {
    const read = await token(['housekeeping-inventory:read']);
    const accommodationUnitId = '1c0a8b6e-1e8e-4fc9-9f44-96b0af2b7de6';
    inventory.listBalances.mockResolvedValueOnce({
      data: [],
      pagination: { page: 1, limit: 100, total: 0, totalPages: 0 },
    });

    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/material-balances')
      .query({
        location: 'LAUNDRY',
        accommodationUnitId,
        page: 1,
        limit: 100,
      })
      .set('Authorization', `Bearer ${read}`)
      .expect(200)
      .expect({
        data: [],
        pagination: { page: 1, limit: 100, total: 0, totalPages: 0 },
      });

    expect(inventory.listBalances).toHaveBeenCalledWith({
      location: 'LAUNDRY',
      accommodationUnitId,
      includeZero: false,
      page: 1,
      limit: 100,
    });
  });

  it('protects material catalog routes and separates management permissions', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/materials')
      .expect(401);
    const read = await token(['housekeeping-inventory:read']);
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/materials?page=1&limit=20')
      .set('Authorization', `Bearer ${read}`)
      .expect(200)
      .expect({
        data: [HOUSEKEEPING_MATERIAL_EXAMPLE],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
    await request(app.getHttpServer())
      .post('/api/v1/housekeeping/materials')
      .set('Authorization', `Bearer ${read}`)
      .send({
        sku: 'DET-01',
        name: 'Detergent',
        kind: 'CONSUMABLE',
        unitId: HOUSEKEEPING_MATERIAL_EXAMPLE.unit.id,
      })
      .expect(403);
  });

  it('gates stock-in, issue, return, and adjustment operations independently', async () => {
    const issue = await token(['housekeeping-inventory:issue']);
    await request(app.getHttpServer())
      .post('/api/v1/housekeeping/material-movements/stock-in')
      .set('Authorization', `Bearer ${issue}`)
      .send({
        type: 'STOCK_IN',
        idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1283',
        lines: [
          { materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id, quantity: '1' },
        ],
      })
      .expect(403);

    const stockIn = await token(['housekeeping-inventory:stock-in']);
    await request(app.getHttpServer())
      .post('/api/v1/housekeeping/material-movements/stock-in')
      .set('Authorization', `Bearer ${stockIn}`)
      .send({
        type: 'STOCK_IN',
        idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1284',
        lines: [
          { materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id, quantity: '1' },
        ],
      })
      .expect(201);
    expect(inventory.createMovement).toHaveBeenCalled();
  });

  it.each([
    ['consume', 'CONSUME', 'housekeeping-inventory:issue'],
    ['transfer', 'TRANSFER', 'housekeeping-inventory:issue'],
    ['dispose', 'DISPOSE', 'housekeeping-inventory:adjust'],
  ])(
    'protects %s and exposes in-use/location movement details',
    async (route, type, permission) => {
      const body = {
        type,
        idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1285',
        ...(type === 'TRANSFER'
          ? { destinationLocationId: '8902cf7c-4fbe-4984-8293-c591dbe89442' }
          : {}),
        ...(type === 'DISPOSE' ? { reason: 'Damaged during use' } : {}),
        sourceLocationId: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
        lines: [
          {
            materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id,
            quantity: '1',
          },
        ],
      };
      await request(app.getHttpServer())
        .post(`/api/v1/housekeeping/material-movements/${route}`)
        .send(body)
        .expect(401);
      const read = await token(['housekeeping-inventory:read']);
      await request(app.getHttpServer())
        .post(`/api/v1/housekeeping/material-movements/${route}`)
        .set('Authorization', `Bearer ${read}`)
        .send(body)
        .expect(403);
      const authorized = await token([permission]);
      const result = await request(app.getHttpServer())
        .post(`/api/v1/housekeeping/material-movements/${route}`)
        .set('Authorization', `Bearer ${authorized}`)
        .send(body)
        .expect(201);
      expect((result.body as { lines: unknown[] }).lines[0]).toMatchObject({
        beforeInUseQuantity: '0.000',
        afterInUseQuantity: '1.500',
        destinationLocation: { type: 'GENERAL_USE' },
      });
      expect(inventory.createMovement).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining(body),
        expect.anything(),
      );
    },
  );

  it('requires sources/destinations and refuses mismatched route movement types', async () => {
    const authorized = await token(['housekeeping-inventory:issue']);
    for (const [route, body] of [
      ['issue', { type: 'ISSUE' }],
      ['consume', { type: 'CONSUME' }],
      [
        'consume',
        {
          type: 'ISSUE',
          destinationLocationId: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
        },
      ],
    ] as const) {
      await request(app.getHttpServer())
        .post(`/api/v1/housekeeping/material-movements/${route}`)
        .set('Authorization', `Bearer ${authorized}`)
        .send({
          ...body,
          idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1285',
          lines: [
            { materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id, quantity: '1' },
          ],
        })
        .expect(400);
    }
    expect(inventory.createMovement).not.toHaveBeenCalled();
  });

  it('rejects the retired material kind and accepts REUSABLE', async () => {
    const manage = await token(['housekeeping-inventory:manage']);
    const body = {
      sku: 'TOWEL',
      name: 'Towel',
      unitId: HOUSEKEEPING_MATERIAL_EXAMPLE.unit.id,
    };
    await request(app.getHttpServer())
      .post('/api/v1/housekeeping/materials')
      .set('Authorization', `Bearer ${manage}`)
      .send({ ...body, kind: 'LINEN' })
      .expect(400);
    inventory.createMaterial.mockResolvedValue({
      ...HOUSEKEEPING_MATERIAL_EXAMPLE,
      kind: 'REUSABLE',
    });
    await request(app.getHttpServer())
      .post('/api/v1/housekeeping/materials')
      .set('Authorization', `Bearer ${manage}`)
      .send({ ...body, kind: 'REUSABLE' })
      .expect(201)
      .expect(({ body: result }) => {
        expect(result).toMatchObject({
          kind: 'REUSABLE',
          inUseQuantity: '1.500',
          balances: expect.arrayContaining([
            expect.objectContaining({
              location: expect.objectContaining({
                type: 'GENERAL_USE',
              }) as unknown,
            }),
          ]) as unknown,
        });
      });
  });

  it('returns a structured conflict for exhausted source balances', async () => {
    const authorized = await token(['housekeeping-inventory:issue']);
    inventory.createMovement.mockRejectedValueOnce(
      new ConflictException(
        'Insufficient available quantity for material TEST-01',
      ),
    );
    const result = await request(app.getHttpServer())
      .post('/api/v1/housekeeping/material-movements/consume')
      .set('Authorization', `Bearer ${authorized}`)
      .send({
        type: 'CONSUME',
        idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1285',
        sourceLocationId: 'b9f29b69-551a-4822-8838-ea1c31dfdd25',
        lines: [
          {
            materialId: HOUSEKEEPING_MATERIAL_EXAMPLE.id,
            quantity: '1',
          },
        ],
      })
      .expect(409);
    expect((result.body as { message: string }).message).toBe(
      'Insufficient available quantity for material TEST-01',
    );
  });

  it('protects location listing and returns typed room identities', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/inventory-locations')
      .expect(401);
    const read = await token(['housekeeping-inventory:read']);
    const data = [HOUSEKEEPING_MATERIAL_EXAMPLE.balances[0].location];
    inventory.listLocations.mockResolvedValueOnce({
      data,
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    const result = await request(app.getHttpServer())
      .get('/api/v1/housekeeping/inventory-locations')
      .set('Authorization', `Bearer ${read}`)
      .expect(200);
    expect(result.body).toMatchObject({ data });
  });
  afterAll(async () => app.close());
});
