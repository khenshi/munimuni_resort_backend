import {
  INestApplication,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { TokenService } from '../src/auth/services/token.service';
import { NotificationsService } from '../src/notifications/notifications.service';

const userId = 'a397bdf8-32ec-4d98-a6a8-48d93564934c';
const notificationId = 'abcbdf84-93bf-4bf5-ae55-3aa21e4650b8';
const payload = {
  sub: userId,
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'STAFF',
  permissions: [],
  mustChangePassword: false,
};

describe('Staff notifications (HTTP)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  let token: string;
  const notifications = {
    list: jest.fn(),
    unreadCount: jest.fn(),
    read: jest.fn(),
    readAll: jest.fn(),
  };
  const sessions = { validate: jest.fn() };

  beforeAll(async () => {
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(NotificationsService)
      .useValue(notifications)
      .overrideProvider(AuthSessionService)
      .useValue(sessions)
      .compile();
    app = fixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(async () => {
    jest.clearAllMocks();
    sessions.validate.mockResolvedValue(undefined);
    token = await tokens.signAccessToken(payload);
    notifications.list.mockResolvedValue({
      data: [
        {
          id: notificationId,
          type: 'TASK_ASSIGNED',
          title: 'Housekeeping task assigned',
          message: 'You were assigned housekeeping work for ROOM-1.',
          resourceType: 'HOUSEKEEPING_TASK',
          resourceId: notificationId,
          createdAt: '2026-10-03T08:00:00.000Z',
          readAt: null,
          recipient: 'private@example.com',
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    notifications.unreadCount.mockResolvedValue({ unreadCount: 1 });
    notifications.read.mockResolvedValue(undefined);
    notifications.readAll.mockResolvedValue(undefined);
  });
  afterAll(async () => {
    await app.close();
  });

  it('requires authenticated requests', async () => {
    await request(app.getHttpServer()).get('/api/v1/notifications').expect(401);
    expect(notifications.list).not.toHaveBeenCalled();
  });
  it('allows staff without operational grants to read their filtered inbox and serializes only safe fields', async () => {
    const result = await request(app.getHttpServer())
      .get('/api/v1/notifications?unreadOnly=true')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(notifications.list).toHaveBeenCalledWith(userId, {
      page: 1,
      limit: 20,
      unreadOnly: true,
    });
    expect(JSON.stringify(result.body)).not.toContain('private@example.com');
  });
  it.each(['userId=other', 'unreadOnly=yes', 'limit=101'])(
    'rejects invalid query %s',
    async (query) => {
      await request(app.getHttpServer())
        .get(`/api/v1/notifications?${query}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    },
  );
  it('returns the current user’s unread count', async () => {
    const result = await request(app.getHttpServer())
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(result.body).toEqual({ unreadCount: 1 });
    expect(notifications.unreadCount).toHaveBeenCalledWith(userId);
  });
  it('marks one or all notifications read with empty 204 responses', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    expect(notifications.read).toHaveBeenCalledWith(userId, notificationId);
    await request(app.getHttpServer())
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    expect(notifications.readAll).toHaveBeenCalledWith(userId);
  });
  it('returns generic 404 for another user’s notification', async () => {
    notifications.read.mockRejectedValue(
      new NotFoundException('Notification not found'),
    );
    await request(app.getHttpServer())
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });
  it('rejects revoked sessions before reading the inbox', async () => {
    sessions.validate.mockRejectedValue(
      new UnauthorizedException('Session is invalid'),
    );
    await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    expect(notifications.list).not.toHaveBeenCalled();
  });
  it('returns 503 when notifications are disabled', async () => {
    notifications.list.mockRejectedValue(
      new ServiceUnavailableException('Notifications are unavailable'),
    );
    await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${token}`)
      .expect(503);
  });
  it('keeps forced-password accounts blocked', async () => {
    token = await tokens.signAccessToken({
      ...payload,
      mustChangePassword: true,
    });
    await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });
  it('documents the four inbox routes and error/response contracts', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test').build(),
    );
    expect(
      doc.paths['/api/v1/notifications'].get!.responses['200'],
    ).toBeDefined();
    expect(
      doc.paths['/api/v1/notifications/unread-count'].get!.responses['200'],
    ).toBeDefined();
    for (const path of [
      '/api/v1/notifications/read-all',
      '/api/v1/notifications/{id}/read',
    ])
      expect(doc.paths[path].patch!.responses['204']).toBeDefined();
    expect(
      doc.paths['/api/v1/notifications/{id}/read'].patch!.responses['404'],
    ).toBeDefined();
    expect(
      doc.paths['/api/v1/notifications'].get!.responses['503'],
    ).toBeDefined();
  });
});
