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

const auditResponse = {
  data: [
    {
      id: '5acaf02e-6d79-43ad-be2e-73438ec81da7',
      actor: {
        id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
        email: 'admin@example.com',
        firstName: 'Test',
        lastName: 'Admin',
      },
      action: 'USER_CREATED',
      targetType: 'USER',
      targetId: '86d38a39-43c0-4214-a936-74c80377af1a',
      details: { after: { role: 'MANAGER' } },
      ipAddress: '127.0.0.1',
      userAgent: 'test',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

const systemAuditResponse = {
  data: [
    {
      id: '59c383d5-73da-4e39-89a6-f34d687fb378',
      actor: null,
      action: 'DEMO_DATA_SEEDED',
      targetType: 'SYSTEM',
      targetId: null,
      details: { scope: 'development' },
      ipAddress: null,
      userAgent: null,
      createdAt: '2026-10-17T16:09:21.433Z',
    },
  ],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

describe('Audit log routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let superadminToken: string;
  let missingPermissionToken: string;
  const audit = { findAll: jest.fn() };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(AuditService)
      .useValue(audit)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();

    const payload = {
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access' as const,
      role: 'SUPERADMIN',
      mustChangePassword: false,
    };
    superadminToken = await tokens.signAccessToken({
      ...payload,
      permissions: ['audit:read'],
    });
    missingPermissionToken = await tokens.signAccessToken({
      ...payload,
      permissions: [],
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    audit.findAll.mockResolvedValue(auditResponse);
  });

  it('requires authentication and audit permission', async () => {
    await request(app.getHttpServer()).get('/api/v1/audit-logs').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${missingPermissionToken}`)
      .expect(403);
  });

  it('validates filters and returns paginated audit records', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/audit-logs?from=invalid')
      .set('Authorization', `Bearer ${superadminToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/audit-logs?action=USER_CREATED&page=1&limit=20')
      .set('Authorization', `Bearer ${superadminToken}`)
      .expect(200)
      .expect(auditResponse);

    expect(audit.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'SUPERADMIN' }),
      { action: 'USER_CREATED', page: 1, limit: 20 },
    );
  });

  it('serializes seeded system audit records', async () => {
    audit.findAll.mockResolvedValueOnce(systemAuditResponse);

    await request(app.getHttpServer())
      .get(
        '/api/v1/audit-logs?action=DEMO_DATA_SEEDED&targetType=SYSTEM&page=1&limit=20',
      )
      .set('Authorization', `Bearer ${superadminToken}`)
      .expect(200)
      .expect(systemAuditResponse);

    expect(audit.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'SUPERADMIN' }),
      {
        action: 'DEMO_DATA_SEEDED',
        targetType: 'SYSTEM',
        page: 1,
        limit: 20,
      },
    );
  });

  afterAll(async () => app.close());
});
