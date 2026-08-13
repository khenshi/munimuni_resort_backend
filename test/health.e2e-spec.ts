import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Health routes (e2e)', () => {
  let app: INestApplication<App>;
  const queryRaw = jest.fn();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: queryRaw })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.init();
  });

  beforeEach(() => queryRaw.mockResolvedValue([{ '?column?': 1 }]));

  it('GET /api/v1/health/live reports process liveness', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200);
    const body = response.body as {
      status: string;
      service: string;
      timestamp: unknown;
      uptime: unknown;
    };

    expect(body).toMatchObject({
      status: 'ok',
      service: 'munimuni-backend',
    });
    expect(body.timestamp).toEqual(expect.any(String));
    expect(body.uptime).toEqual(expect.any(Number));
  });

  it('GET /api/v1/health/ready reports database readiness', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200)
      .expect((response) => {
        const body = response.body as { checks: unknown };
        expect(body.checks).toEqual({ database: 'up' });
      });
  });

  it('GET /api/v1/health/ready returns 503 when the database is down', async () => {
    queryRaw.mockRejectedValueOnce(new Error('connection failed'));

    await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(503)
      .expect((response) => {
        const body = response.body as { message: unknown };
        expect(body.message).toBe('Database is unavailable');
      });
  });

  afterAll(async () => app.close());
});
