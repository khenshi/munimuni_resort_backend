import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { TokenService } from '../src/auth/services/token.service';
import { RevenueService } from '../src/revenue/revenue.service';
import { roles } from '../prisma/identity-definitions';

const metadata = {
  currency: 'PHP',
  timezone: 'Asia/Manila',
  generatedAt: '2026-10-05T00:00:00.000Z',
  filters: {
    from: '2026-10-01',
    to: '2026-10-05',
    source: 'ALL',
    method: null,
  },
};
const totals = {
  moneyReceived: '100.00',
  refundsPaid: '20.00',
  netRevenue: '80.00',
  paymentCount: 1,
  refundCount: 1,
};
describe('Revenue HTTP contracts', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const service = {
    summary: jest.fn(),
    trends: jest.fn(),
    transactions: jest.fn(),
    sales: jest.fn(),
  };
  beforeAll(async () => {
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(RevenueService)
      .useValue(service)
      .compile();
    app = fixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    service.summary.mockResolvedValue({
      ...metadata,
      totals,
      bySource: [{ source: 'BOOKING', ...totals }],
      byMethod: [{ method: 'CASH', ...totals }],
      cumulative: {
        asOf: metadata.generatedAt,
        scope: 'ALL_SOURCES_ALL_METHODS',
        netCollectedToDate: '5000.00',
        outstandingAgreedRefunds: '100.00',
      },
      internalNotes: 'private',
    });
    service.trends.mockResolvedValue({
      ...metadata,
      groupBy: 'DAY',
      data: [{ bucket: '2026-10-01', ...totals }],
    });
    service.transactions.mockResolvedValue({
      ...metadata,
      direction: 'ALL',
      status: 'ALL',
      data: [
        {
          id: 'abcbdf84-93bf-4bf5-ae55-3aa21e4650b8',
          reference: 'PAY-ABC',
          direction: 'IN',
          amount: '100.00',
          movementAt: metadata.generatedAt,
          source: 'BOOKING',
          method: 'CASH',
          receivingAccountId: null,
          receivingAccountSnapshot: null,
          status: 'VOIDED',
          voidedAt: metadata.generatedAt,
          includedInTotals: false,
          paymentId: 'abcbdf84-93bf-4bf5-ae55-3aa21e4650b8',
          paymentReference: 'PAY-ABC',
          reservationId: null,
          bookingReference: null,
          equipmentRentalId: null,
          rentalReference: null,
          externalReference: 'private',
          voidReason: 'private',
          contactEmail: 'private',
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    service.sales.mockResolvedValue({
      currency: 'PHP',
      timezone: 'Asia/Manila',
      generatedAt: metadata.generatedAt,
      filters: { from: '2026-10-01', to: '2026-10-05' },
      bookingGrossSales: '120.00',
      bookingDiscounts: '20.00',
      bookingSales: '100.00',
      rentalSales: '50.00',
      completedSales: '150.00',
      completedStayCount: 1,
      retainedCancellationFees: '20.00',
      cancellationCount: 1,
      legacyCompletedStaysWithoutSnapshot: 0,
    });
  });
  afterAll(async () => {
    await app.close();
  });
  const token = (permissions: string[], role = 'FINANCE') =>
    tokens.signAccessToken({
      sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'access',
      role,
      mustChangePassword: false,
      permissions,
    });
  it.each(['summary', 'trends', 'transactions', 'sales'])(
    'protects %s and allows the dedicated report permission',
    async (route) => {
      await request(app.getHttpServer())
        .get(`/api/v1/revenue/${route}`)
        .expect(401);
      await request(app.getHttpServer())
        .get(`/api/v1/revenue/${route}`)
        .set('Authorization', `Bearer ${await token(['payments:read'])}`)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/v1/revenue/${route}`)
        .set('Authorization', `Bearer ${await token(['revenue:read'])}`)
        .expect(200);
    },
  );
  it('keeps Finance report-only and preserves Admin and Superadmin defaults', () => {
    expect(roles.find((r) => r.key === 'FINANCE')?.permissions).toEqual([
      'revenue:read',
    ]);
    for (const key of ['ADMIN', 'SUPERADMIN'])
      expect(roles.find((r) => r.key === key)?.permissions).toContain(
        'revenue:read',
      );
    expect(roles.find((r) => r.key === 'MANAGER')?.permissions).not.toContain(
      'revenue:read',
    );
  });
  it('serializes reports without private ledger fields', async () => {
    const access = await token(['revenue:read']);
    const result = await request(app.getHttpServer())
      .get('/api/v1/revenue/transactions')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    const body = result.body as { data: Array<Record<string, unknown>> };
    expect(body.data[0]).toMatchObject({
      status: 'VOIDED',
      includedInTotals: false,
      amount: '100.00',
    });
    for (const key of ['externalReference', 'voidReason', 'contactEmail'])
      expect(body.data[0]).not.toHaveProperty(key);
    const summary = await request(app.getHttpServer())
      .get('/api/v1/revenue/summary')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    expect(summary.body).not.toHaveProperty('internalNotes');
  });
  it.each([
    'from=2026-10-01',
    'from=2026-10-06&to=2026-10-01',
    'method=INVALID',
    'source=STAFF',
    'limit=101',
    'direction=UNKNOWN',
  ])('rejects invalid report filters %s', async (query) => {
    await request(app.getHttpServer())
      .get(`/api/v1/revenue/transactions?${query}`)
      .set('Authorization', `Bearer ${await token(['revenue:read'])}`)
      .expect(400);
    expect(service.transactions).not.toHaveBeenCalled();
  });
  it('generates all report contracts and fee acknowledgement schemas', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Revenue').build(),
    );
    for (const route of ['summary', 'trends', 'transactions', 'sales'])
      expect(
        document.paths[`/api/v1/revenue/${route}`].get?.responses['200'],
      ).toBeDefined();
    expect(
      document.paths['/api/v1/public/booking-management/fee-policy'].get,
    ).toBeDefined();
    const schema = document.components?.schemas?.SubmitBookingChangeDto as {
      required?: string[];
    };
    expect(schema.required).toContain('acknowledgeFees');
  });
});
