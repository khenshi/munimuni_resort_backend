import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type {
  AccessTokenPayload,
  SessionContext,
} from '../src/auth/auth.types';
import { TokenService } from '../src/auth/services/token.service';
import { RolesService } from '../src/roles/roles.service';
import { UsersService } from '../src/users/users.service';

const staff = {
  id: '86d38a39-43c0-4214-a936-74c80377af1a',
  email: 'staff@example.com',
  firstName: 'Staff',
  lastName: 'Member',
  status: 'ACTIVE',
  mustChangePassword: true,
  role: 'MANAGER',
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('Staff administration routes (e2e)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let adminToken: string;
  let readOnlyToken: string;
  const users = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    updateStatus: jest.fn(),
    resetPassword: jest.fn(),
  };
  const roles = { findAll: jest.fn() };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(UsersService)
      .useValue(users)
      .overrideProvider(RolesService)
      .useValue(roles)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();

    const basePayload = {
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access' as const,
      role: 'ADMIN',
      mustChangePassword: false,
    };
    adminToken = await tokens.signAccessToken({
      ...basePayload,
      permissions: [
        'users:create',
        'users:read',
        'users:update',
        'users:suspend',
        'users:reset-password',
        'roles:read',
      ],
    });
    readOnlyToken = await tokens.signAccessToken({
      ...basePayload,
      permissions: ['users:read'],
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    users.create.mockResolvedValue(staff);
    users.findAll.mockResolvedValue({
      data: [staff],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    roles.findAll.mockResolvedValue([
      {
        key: 'MANAGER',
        name: 'Manager',
        description: 'Resort management operations',
        permissions: [],
      },
    ]);
  });

  it('requires authentication and the route permission', async () => {
    await request(app.getHttpServer()).get('/api/v1/users').expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${readOnlyToken}`)
      .send({
        email: 'staff@example.com',
        firstName: 'Staff',
        lastName: 'Member',
        role: 'MANAGER',
        temporaryPassword: 'temporary-password',
      })
      .expect(403);
  });

  it('validates staff creation and omits password material', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'invalid' })
      .expect(400);

    const response = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'STAFF@EXAMPLE.COM',
        firstName: 'Staff',
        lastName: 'Member',
        role: 'MANAGER',
        temporaryPassword: 'temporary-password',
      })
      .expect(201);

    expect(response.body).toEqual(staff);
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(response.body).not.toHaveProperty('temporaryPassword');
    const createCall = users.create.mock.calls[0] as unknown as [
      AccessTokenPayload,
      { email: string },
      SessionContext,
    ];
    expect(createCall[0].role).toBe('ADMIN');
    expect(createCall[1].email).toBe('staff@example.com');
    expect(typeof createCall[2].ipAddress).toBe('string');
  });

  it('returns paginated users and assignable roles', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/users?page=1&limit=20')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect({
        data: [staff],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });

    await request(app.getHttpServer())
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect([
        {
          key: 'MANAGER',
          name: 'Manager',
          description: 'Resort management operations',
          permissions: [],
        },
      ]);
  });

  afterAll(async () => app.close());
});
