import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { HousekeepingService } from '../src/housekeeping/housekeeping.service';
import { HOUSEKEEPING_TASK_EXAMPLE } from '../src/housekeeping/housekeeping.examples';

describe('Housekeeping routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const housekeeping = {
    list: jest.fn(),
    findOne: jest.fn(),
    createManual: jest.fn(),
    claim: jest.fn(),
    assign: jest.fn(),
    start: jest.fn(),
    complete: jest.fn(),
    cancel: jest.fn(),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HousekeepingService)
      .useValue(housekeeping)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    housekeeping.list.mockResolvedValue({
      data: [HOUSEKEEPING_TASK_EXAMPLE],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    housekeeping.findOne.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.createManual.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.claim.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.assign.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.start.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.complete.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.cancel.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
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

  it('protects task routes and honors separate permissions', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/tasks')
      .expect(401);
    const read = await token(['housekeeping:read']);
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/tasks?page=1&limit=20')
      .set('Authorization', `Bearer ${read}`)
      .expect(200)
      .expect({
        data: [HOUSEKEEPING_TASK_EXAMPLE],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
    await request(app.getHttpServer())
      .post('/api/v1/housekeeping/tasks')
      .set('Authorization', `Bearer ${read}`)
      .send({
        accommodationUnitId: HOUSEKEEPING_TASK_EXAMPLE.accommodationUnit.id,
      })
      .expect(403);
  });

  it('creates manual work and supports claim/start/complete actions', async () => {
    const create = await token(['housekeeping:create']);
    await request(app.getHttpServer())
      .post('/api/v1/housekeeping/tasks')
      .set('Authorization', `Bearer ${create}`)
      .send({
        accommodationUnitId: HOUSEKEEPING_TASK_EXAMPLE.accommodationUnit.id,
        priority: 'HIGH',
        notes: 'Spill cleanup',
      })
      .expect(201);

    const update = await token(['housekeeping:update']);
    await request(app.getHttpServer())
      .post(`/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/claim`)
      .set('Authorization', `Bearer ${update}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/start`)
      .set('Authorization', `Bearer ${update}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/complete`,
      )
      .set('Authorization', `Bearer ${update}`)
      .expect(200);
    expect(housekeeping.claim).toHaveBeenCalled();
    expect(housekeeping.start).toHaveBeenCalled();
    expect(housekeeping.complete).toHaveBeenCalled();
  });

  it('requires assignment and cancellation permissions', async () => {
    const update = await token(['housekeeping:update']);
    await request(app.getHttpServer())
      .patch(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/assignee`,
      )
      .set('Authorization', `Bearer ${update}`)
      .send({ assignedToUserId: null })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/cancel`)
      .set('Authorization', `Bearer ${update}`)
      .send({ reason: 'Duplicate task' })
      .expect(403);
  });

  afterAll(async () => app.close());
});
