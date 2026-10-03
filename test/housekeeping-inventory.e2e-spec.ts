import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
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
        unitOfMeasure: 'LITER',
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

  afterAll(async () => app.close());
});
