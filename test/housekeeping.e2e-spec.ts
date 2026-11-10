import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { HousekeepingService } from '../src/housekeeping/housekeeping.service';
import {
  HOUSEKEEPING_ASSIGNEE_EXAMPLE,
  HOUSEKEEPING_TASK_EXAMPLE,
} from '../src/housekeeping/housekeeping.examples';

describe('Housekeeping routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const housekeeping = {
    list: jest.fn(),
    findOne: jest.fn(),
    assignees: jest.fn(),
    createManual: jest.fn(),
    replaceMaterials: jest.fn(),
    amendRequirements: jest.fn(),
    startPreview: jest.fn(),
    completionPreview: jest.fn(),
    roomInventory: jest.fn(),
    claim: jest.fn(),
    assign: jest.fn(),
    start: jest.fn(),
    complete: jest.fn(),
    cancel: jest.fn(),
  };
  const database = { authSession: { findUnique: jest.fn() } };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(HousekeepingService)
      .useValue(housekeeping)
      .overrideProvider(PrismaService)
      .useValue(database)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    database.authSession.findUnique.mockResolvedValue({
      userId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      revokedAt: null,
      expiresAt: new Date('2099-01-01'),
      user: {
        status: 'ACTIVE',
        mustChangePassword: false,
        role: {
          key: 'MANAGER',
          rolePermissions: [
            'housekeeping:read',
            'housekeeping:create',
            'housekeeping:update',
            'housekeeping:assign',
            'housekeeping:cancel',
          ].map((key) => ({ permission: { key } })),
        },
      },
    });
    housekeeping.list.mockResolvedValue({
      data: [HOUSEKEEPING_TASK_EXAMPLE],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    housekeeping.findOne.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.assignees.mockResolvedValue({
      data: [HOUSEKEEPING_ASSIGNEE_EXAMPLE],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    housekeeping.createManual.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.replaceMaterials.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.amendRequirements.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.startPreview.mockResolvedValue({
      taskId: HOUSEKEEPING_TASK_EXAMPLE.id,
      version: 1,
      status: 'PENDING',
      canStart: true,
      requiresInspection: false,
      blockers: [],
      materials: [],
      roomTargets: [],
      roomBalances: [],
    });
    housekeeping.completionPreview.mockResolvedValue({
      taskId: HOUSEKEEPING_TASK_EXAMPLE.id,
      version: 1,
      status: 'IN_PROGRESS',
      canComplete: true,
      blockers: [],
      outstandingAllocations: [],
    });
    housekeeping.roomInventory.mockResolvedValue({
      accommodationUnit: HOUSEKEEPING_TASK_EXAMPLE.accommodationUnit,
      materials: [],
    });
    housekeeping.claim.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.assign.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.start.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.complete.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
    housekeeping.cancel.mockResolvedValue(HOUSEKEEPING_TASK_EXAMPLE);
  });

  const token = (
    permissions: string[],
    role = permissions.includes('housekeeping:assign')
      ? 'MANAGER'
      : 'HOUSEKEEPING',
  ) =>
    tokens.signAccessToken({
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role,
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

  it('rejects suspended sessions and live permission removal behind an unexpired access token', async () => {
    const read = await token(['housekeeping:read']);
    database.authSession.findUnique.mockResolvedValueOnce({
      userId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      revokedAt: new Date(),
      expiresAt: new Date('2099-01-01'),
      user: {
        status: 'SUSPENDED',
        mustChangePassword: false,
        role: { key: 'HOUSEKEEPING', rolePermissions: [] },
      },
    });
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/tasks')
      .set('Authorization', `Bearer ${read}`)
      .expect(401);
    expect(housekeeping.list).not.toHaveBeenCalled();

    database.authSession.findUnique.mockResolvedValueOnce({
      userId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      revokedAt: null,
      expiresAt: new Date('2099-01-01'),
      user: {
        status: 'ACTIVE',
        mustChangePassword: false,
        role: { key: 'HOUSEKEEPING', rolePermissions: [] },
      },
    });
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/tasks')
      .set('Authorization', `Bearer ${read}`)
      .expect(403);
    expect(housekeeping.list).not.toHaveBeenCalled();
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

    await request(app.getHttpServer())
      .put(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/materials`,
      )
      .set('Authorization', `Bearer ${await token(['housekeeping:update'])}`)
      .send({ materials: [] })
      .expect(200);

    await request(app.getHttpServer())
      .patch(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/requirements`,
      )
      .set('Authorization', `Bearer ${await token(['housekeeping:update'])}`)
      .send({ materials: [], reason: 'Approved shortage exception' })
      .expect(200);

    await request(app.getHttpServer())
      .post(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/start-preview`,
      )
      .set('Authorization', `Bearer ${await token(['housekeeping:update'])}`)
      .expect(200);

    const update = await token(['housekeeping:update']);
    const operationKey = 'd629857b-f83f-4a26-83c4-8da9ca947dc2';
    await request(app.getHttpServer())
      .post(`/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/claim`)
      .set('Authorization', `Bearer ${update}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/start`)
      .set('Authorization', `Bearer ${update}`)
      .send({ operationKey, inspection: [] })
      .expect(200);
    await request(app.getHttpServer())
      .post(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/completion-preview`,
      )
      .set('Authorization', `Bearer ${update}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/complete`,
      )
      .set('Authorization', `Bearer ${update}`)
      .send({ dispositions: [] })
      .expect(200);
    expect(housekeeping.claim).toHaveBeenCalled();
    expect(housekeeping.replaceMaterials).toHaveBeenCalledWith(
      expect.anything(),
      HOUSEKEEPING_TASK_EXAMPLE.id,
      { materials: [] },
      expect.anything(),
    );
    expect(housekeeping.amendRequirements).toHaveBeenCalledWith(
      expect.anything(),
      HOUSEKEEPING_TASK_EXAMPLE.id,
      { materials: [], reason: 'Approved shortage exception' },
      expect.anything(),
    );
    expect(housekeeping.startPreview).toHaveBeenCalledWith(
      expect.anything(),
      HOUSEKEEPING_TASK_EXAMPLE.id,
    );
    expect(housekeeping.completionPreview).toHaveBeenCalledWith(
      expect.anything(),
      HOUSEKEEPING_TASK_EXAMPLE.id,
    );
    expect(housekeeping.start).toHaveBeenCalled();
    expect(housekeeping.start).toHaveBeenCalledWith(
      expect.anything(),
      HOUSEKEEPING_TASK_EXAMPLE.id,
      { operationKey, inspection: [] },
      expect.anything(),
    );
    expect(housekeeping.complete).toHaveBeenCalled();
  });

  it('returns the unified room inventory view', async () => {
    const read = await token(['housekeeping:read']);
    await request(app.getHttpServer())
      .get(
        `/api/v1/housekeeping/rooms/${HOUSEKEEPING_TASK_EXAMPLE.accommodationUnit.id}/inventory`,
      )
      .set('Authorization', `Bearer ${read}`)
      .expect(200)
      .expect({
        accommodationUnit: HOUSEKEEPING_TASK_EXAMPLE.accommodationUnit,
        materials: [],
      });
    expect(housekeeping.roomInventory).toHaveBeenCalledWith(
      HOUSEKEEPING_TASK_EXAMPLE.accommodationUnit.id,
    );
  });

  it('requires assignment and cancellation permissions', async () => {
    const update = await token(['housekeeping:update']);
    await request(app.getHttpServer())
      .patch(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/assignee`,
      )
      .set('Authorization', `Bearer ${update}`)
      .send({ assignedToStaffId: null })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/cancel`)
      .set('Authorization', `Bearer ${update}`)
      .send({ reason: 'Duplicate task' })
      .expect(403);
  });

  it('rejects removed user-assignment contracts and conflicting task filters', async () => {
    const assign = await token(['housekeeping:assign']);
    await request(app.getHttpServer())
      .patch(
        `/api/v1/housekeeping/tasks/${HOUSEKEEPING_TASK_EXAMPLE.id}/assignee`,
      )
      .set('Authorization', `Bearer ${assign}`)
      .send({ assignedToUserId: null })
      .expect(400);
    const read = await token(['housekeeping:read']);
    await request(app.getHttpServer())
      .get(
        '/api/v1/housekeeping/tasks?assignedToUserId=a397bdf8-32ec-4d98-a6a8-48d93564934c',
      )
      .set('Authorization', `Bearer ${read}`)
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/tasks?mine=true&unassigned=true')
      .set('Authorization', `Bearer ${read}`)
      .expect(400);
  });

  it('lists eligible assignees behind the assignment permission', async () => {
    const read = await token(['housekeeping:read']);
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/assignees')
      .set('Authorization', `Bearer ${read}`)
      .expect(403);
    const assign = await token(['housekeeping:assign']);
    await request(app.getHttpServer())
      .get('/api/v1/housekeeping/assignees?page=1&limit=20')
      .set('Authorization', `Bearer ${assign}`)
      .expect(200)
      .expect({
        data: [HOUSEKEEPING_ASSIGNEE_EXAMPLE],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
  });

  afterAll(async () => app.close());
});
