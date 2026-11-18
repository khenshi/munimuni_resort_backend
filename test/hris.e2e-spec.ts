import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { HrisService } from '../src/hris/hris.service';
import {
  HRIS_IDS as id,
  STAFF_EXAMPLE,
  ATTENDANCE_EXAMPLE,
  ROSTER_EXAMPLE,
  LEAVE_EXAMPLE,
  CORRECTION_EXAMPLE,
  HRIS_EXAMPLES,
} from '../src/hris/hris.examples';

const grants = [
  'staff:read',
  'staff:manage',
  'hris:read',
  'hris:schedule',
  'hris:attendance',
  'hris:leave',
  'hris:approve',
];
describe('Staff and HRIS API (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const hris = {
    createStaff: jest.fn(),
    listStaff: jest.fn(),
    getStaff: jest.fn(),
    me: jest.fn(),
    saveRoster: jest.fn(),
    publish: jest.fn(),
    recordAttendance: jest.fn(),
    requestLeave: jest.fn(),
    requestCorrection: jest.fn(),
    reviewLeave: jest.fn(),
    duties: jest.fn(),
    catalogList: jest.fn(),
    catalogSave: jest.fn(),
  };
  const database = { authSession: { findUnique: jest.fn() } };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(HrisService)
      .useValue(hris)
      .overrideProvider(PrismaService)
      .useValue(database)
      .compile();
    app = module.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    database.authSession.findUnique.mockResolvedValue({
      userId: id.user,
      revokedAt: null,
      expiresAt: new Date('2099-01-01'),
      user: {
        status: 'ACTIVE',
        mustChangePassword: false,
        role: {
          key: 'HR',
          rolePermissions: grants.map((key) => ({ permission: { key } })),
        },
      },
    });
    hris.createStaff.mockResolvedValue(STAFF_EXAMPLE);
    hris.me.mockResolvedValue(STAFF_EXAMPLE);
    hris.getStaff.mockResolvedValue({ ...STAFF_EXAMPLE });
    hris.saveRoster.mockResolvedValue(ROSTER_EXAMPLE);
    hris.publish.mockResolvedValue({ ...ROSTER_EXAMPLE, publishedVersion: 1 });
    hris.recordAttendance.mockResolvedValue(ATTENDANCE_EXAMPLE);
    hris.requestLeave.mockResolvedValue(LEAVE_EXAMPLE);
    hris.requestCorrection.mockResolvedValue(CORRECTION_EXAMPLE);
    hris.duties.mockResolvedValue([]);
    hris.catalogList.mockResolvedValue([]);
    hris.catalogSave.mockResolvedValue(HRIS_EXAMPLES['DepartmentResponseDto']);
  });
  const token = (permissions = grants, role = 'HR') =>
    tokens.signAccessToken({
      sub: id.user,
      sid: id.roster,
      type: 'access',
      role,
      permissions,
      mustChangePassword: false,
    });
  it('requires authentication and separate personnel permission', async () => {
    await request(app.getHttpServer()).get('/api/v1/staff').expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${await token(['staff:read'])}`)
      .send({})
      .expect(403);
    expect(hris.createStaff).not.toHaveBeenCalled();
  });
  it('rejects suspended accounts even with a valid access JWT', async () => {
    database.authSession.findUnique.mockResolvedValue({
      userId: id.user,
      revokedAt: new Date(),
      expiresAt: new Date('2099-01-01'),
      user: { status: 'SUSPENDED' },
    });
    await request(app.getHttpServer())
      .get('/api/v1/hris/me/profile')
      .set('Authorization', `Bearer ${await token()}`)
      .expect(401);
    expect(hris.me).not.toHaveBeenCalled();
  });
  it('creates a staff profile through validated DTOs', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${await token()}`)
      .send({
        employeeNumber: 'MM-001',
        firstName: 'Sample',
        lastName: 'Employee',
        email: 'sample.employee@example.com',
        phone: '+639171234567',
        emergencyContactName: 'Sample Emergency Contact',
        emergencyContactPhone: '+639181234567',
        departmentId: id.department,
        jobTitleId: id.title,
        employmentType: 'REGULAR',
        startDate: '2026-01-01',
      })
      .expect(201)
      .expect(STAFF_EXAMPLE);
  });
  it('configures housekeeping capability through the department-specific contract', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/hris/departments')
      .set('Authorization', `Bearer ${await token()}`)
      .send({
        name: 'Housekeeping',
        active: true,
        housekeepingEnabled: true,
      })
      .expect(201)
      .expect(HRIS_EXAMPLES['DepartmentResponseDto']);
    expect(hris.catalogSave).toHaveBeenCalledWith(
      expect.objectContaining({ sub: id.user }),
      'departments',
      expect.objectContaining({ housekeepingEnabled: true }),
    );
  });
  it('defaults new departments to disabled housekeeping eligibility', async () => {
    const department = {
      ...HRIS_EXAMPLES['DepartmentResponseDto'],
      housekeepingEnabled: false,
    };
    hris.catalogSave.mockResolvedValue(department);
    await request(app.getHttpServer())
      .post('/api/v1/hris/departments')
      .set('Authorization', `Bearer ${await token()}`)
      .send({ name: 'Front Desk', active: true })
      .expect(201)
      .expect(department);
    expect(hris.catalogSave).toHaveBeenCalledWith(
      expect.objectContaining({ sub: id.user }),
      'departments',
      expect.objectContaining({ housekeepingEnabled: false }),
    );
  });
  it('rejects invalid dates and employment categories', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${await token()}`)
      .send({
        employeeNumber: 'MM-001',
        firstName: 'Sample',
        lastName: 'Employee',
        departmentId: id.department,
        jobTitleId: id.title,
        employmentType: 'UNKNOWN',
        startDate: '2026-02-30',
      })
      .expect(400);
    expect(hris.createStaff).not.toHaveBeenCalled();
  });
  it('strips unexpected persistence fields from staff responses', async () => {
    hris.getStaff.mockResolvedValue({
      ...STAFF_EXAMPLE,
      passwordHash: 'must-never-leak',
      providerId: 'must-never-leak',
    });
    const response = await request(app.getHttpServer())
      .get(`/api/v1/staff/${id.staff}`)
      .set('Authorization', `Bearer ${await token()}`)
      .expect(200);
    expect(response.body).toEqual(STAFF_EXAMPLE);
  });
  it('allows linked self-service without operational permissions', async () => {
    database.authSession.findUnique.mockResolvedValue({
      userId: id.user,
      revokedAt: null,
      expiresAt: new Date('2099-01-01'),
      user: {
        status: 'ACTIVE',
        mustChangePassword: false,
        role: { key: 'STAFF', rolePermissions: [] },
      },
    });
    await request(app.getHttpServer())
      .get('/api/v1/hris/me/profile')
      .set('Authorization', `Bearer ${await token([], 'STAFF')}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/staff')
      .set('Authorization', `Bearer ${await token([], 'STAFF')}`)
      .expect(403);
  });
  it('saves and publishes a weekly roster', async () => {
    const auth = `Bearer ${await token()}`;
    await request(app.getHttpServer())
      .post('/api/v1/hris/rosters')
      .set('Authorization', auth)
      .send({
        departmentId: id.department,
        weekStart: '2026-09-28',
        version: 0,
        entries: ROSTER_EXAMPLE.draft,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/hris/rosters/${id.roster}/publish`)
      .set('Authorization', auth)
      .send({ version: 1 })
      .expect(201);
  });
  it('rejects invalid roster duty ranges', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/hris/rosters')
      .set('Authorization', `Bearer ${await token()}`)
      .send({
        departmentId: id.department,
        weekStart: '2026-09-28',
        version: 0,
        entries: [
          { ...ROSTER_EXAMPLE.draft[0], endsAt: '2026-09-27T00:00:00Z' },
        ],
      })
      .expect(400);
    expect(hris.saveRoster).not.toHaveBeenCalled();
  });
  it('records manager-entered attendance and validates breaks', async () => {
    const auth = `Bearer ${await token()}`;
    const input = {
      outcome: 'PRESENT',
      actualStart: ATTENDANCE_EXAMPLE.actualStart,
      actualEnd: ATTENDANCE_EXAMPLE.actualEnd,
      breakMinutes: 60,
    };
    await request(app.getHttpServer())
      .post(`/api/v1/hris/duties/${id.duty}/attendance`)
      .set('Authorization', auth)
      .send(input)
      .expect(201)
      .expect(ATTENDANCE_EXAMPLE);
    await request(app.getHttpServer())
      .post(`/api/v1/hris/duties/${id.duty}/attendance`)
      .set('Authorization', auth)
      .send({ ...input, breakMinutes: 1440 })
      .expect(400);
  });
  it('submits whole-day leave and self-service corrections', async () => {
    const auth = `Bearer ${await token()}`;
    await request(app.getHttpServer())
      .post('/api/v1/hris/me/leaves')
      .set('Authorization', auth)
      .send({
        from: '2026-10-05',
        to: '2026-10-06',
        reason: 'Personal time',
      })
      .expect(201);
    expect(hris.requestLeave).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ from: '2026-10-05' }),
      true,
    );
    await request(app.getHttpServer())
      .post(`/api/v1/hris/me/attendance/${id.attendance}/corrections`)
      .set('Authorization', auth)
      .send({
        version: 1,
        proposal: CORRECTION_EXAMPLE.proposal,
        reason: CORRECTION_EXAMPLE.reason,
      })
      .expect(201);
  });
  it('allows approval notes to be omitted but validates rejection reasons', async () => {
    hris.reviewLeave.mockResolvedValue(LEAVE_EXAMPLE);
    await request(app.getHttpServer())
      .post(`/api/v1/hris/leaves/${id.request}/review`)
      .set('Authorization', `Bearer ${await token()}`)
      .send({ decision: 'APPROVED' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/hris/leaves/${id.request}/review`)
      .set('Authorization', `Bearer ${await token()}`)
      .send({ decision: 'REJECTED' })
      .expect(400);
    expect(hris.reviewLeave).toHaveBeenCalledTimes(1);
  });
  it('rejects unbounded summary/date-list reads', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/hris/me/duties?from=2026-01-01&to=2026-12-31')
      .set('Authorization', `Bearer ${await token()}`)
      .expect(400);
    expect(hris.duties).not.toHaveBeenCalled();
  });
  it('exposes HRIS paths, schemas, new roles and success examples in Swagger', () => {
    const doc = cleanupOpenApiDoc(
      SwaggerModule.createDocument(app, {
        openapi: '3.0.0',
        info: { title: 'Test', version: '1' },
        paths: {},
      }),
    );
    expect(doc.paths['/api/v1/hris/me/profile']).toBeDefined();
    expect(doc.paths['/api/v1/hris/leaves/{id}/review']).toBeDefined();
    expect(doc.paths['/api/v1/hris/corrections/{id}/history']).toBeDefined();
    const response = doc.paths['/api/v1/staff'].post?.responses?.['201'];
    expect(response).toEqual(
      expect.objectContaining({
        content: expect.objectContaining({
          'application/json': expect.objectContaining({
            examples: expect.anything() as unknown,
          }) as unknown,
        }) as unknown,
      }),
    );
    expect(JSON.stringify(doc.components?.schemas?.CreateUserDto)).toContain(
      'HR',
    );
    expect(JSON.stringify(doc.components?.schemas?.CreateUserDto)).toContain(
      'STAFF',
    );
  });
  afterAll(async () => {
    await app.close();
  });
});
