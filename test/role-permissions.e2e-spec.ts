import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { PermissionsService } from '../src/permissions/permissions.service';
import { RolesService } from '../src/roles/roles.service';

const roleResponse = {
  key: 'MANAGER',
  name: 'Manager',
  description: 'Resort management operations',
  permissions: ['roles:read', 'users:read'],
};

describe('Role permission administration routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let superadminToken: string;
  let missingPermissionToken: string;
  const roles = { findAll: jest.fn(), updatePermissions: jest.fn() };
  const permissions = { findAll: jest.fn() };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(RolesService)
      .useValue(roles)
      .overrideProvider(PermissionsService)
      .useValue(permissions)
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
      permissions: ['permissions:read', 'roles:update'],
    });
    missingPermissionToken = await tokens.signAccessToken({
      ...payload,
      permissions: [],
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    permissions.findAll.mockResolvedValue([
      { key: 'users:read', description: 'View user accounts' },
    ]);
    roles.updatePermissions.mockResolvedValue(roleResponse);
  });

  it('protects the permission catalog and update route', async () => {
    await request(app.getHttpServer()).get('/api/v1/permissions').expect(401);
    await request(app.getHttpServer())
      .put('/api/v1/roles/MANAGER/permissions')
      .set('Authorization', `Bearer ${missingPermissionToken}`)
      .send({ permissions: ['users:read'] })
      .expect(403);
  });

  it('returns the permission catalog', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/permissions')
      .set('Authorization', `Bearer ${superadminToken}`)
      .expect(200)
      .expect([{ key: 'users:read', description: 'View user accounts' }]);
  });

  it('prevents modifying superadmin and rejects duplicate keys', async () => {
    await request(app.getHttpServer())
      .put('/api/v1/roles/SUPERADMIN/permissions')
      .set('Authorization', `Bearer ${superadminToken}`)
      .send({ permissions: ['users:read'] })
      .expect(400);

    await request(app.getHttpServer())
      .put('/api/v1/roles/MANAGER/permissions')
      .set('Authorization', `Bearer ${superadminToken}`)
      .send({ permissions: ['users:read', 'users:read'] })
      .expect(400);

    expect(roles.updatePermissions).not.toHaveBeenCalled();
  });

  it('replaces a supported role permission set', async () => {
    await request(app.getHttpServer())
      .put('/api/v1/roles/MANAGER/permissions')
      .set('Authorization', `Bearer ${superadminToken}`)
      .send({ permissions: ['users:read', 'roles:read'] })
      .expect(200)
      .expect(roleResponse);

    expect(roles.updatePermissions).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'SUPERADMIN' }),
      'MANAGER',
      { permissions: ['users:read', 'roles:read'] },
      expect.objectContaining({}),
    );
  });

  afterAll(async () => app.close());
});
