import { AuthSessionService } from '../src/auth/services/auth-session.service';
import { ConflictException, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { TokenService } from '../src/auth/services/token.service';
import { roles } from '../prisma/identity-definitions';
import { UnitDeactivationService } from '../src/accommodations/unit-deactivation.service';

const unitId = '00000000-0000-4000-8000-000000000001';
const assignmentId = '00000000-0000-4000-8000-000000000002';
const replacementId = '00000000-0000-4000-8000-000000000003';
const read = ['accommodations:read', 'reservations:read'];
const write = ['accommodations:update', 'reservations:assign'];
const dto = {
  previewToken: 'a'.repeat(64),
  reason: 'Repairs required',
  replacements: [{ assignmentId, replacementUnitId: replacementId }],
};
const preview = {
  unit: {
    id: unitId,
    code: 'D-01',
    name: 'Room',
    status: 'ACTIVE',
    accommodationTypeId: replacementId,
  },
  previewToken: dto.previewToken,
  hasCheckedInOccupant: false,
  affectedReservations: [],
  validPaymentRequestHolds: [],
  unresolvedAssignmentIds: [],
  catalogBlocker: null,
  canDeactivate: true,
};

describe('Unit deactivation HTTP contract', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const service = { preview: jest.fn(), confirm: jest.fn() };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthSessionService)
      .useValue({ validate: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(UnitDeactivationService)
      .useValue(service)
      .compile();
    app = module.createNestApplication();
    configureApp(app, app.get(ConfigService));
    tokens = app.get(TokenService);
    await app.init();
  });
  beforeEach(() => {
    jest.resetAllMocks();
    service.preview.mockResolvedValue(preview);
    service.confirm.mockResolvedValue({
      unitId,
      status: 'INACTIVE',
      replacements: [
        {
          assignmentId,
          originalUnitId: unitId,
          replacementUnitId: replacementId,
          bookingReference: 'MUNI-TEST',
          paymentRequestReference: null,
        },
      ],
    });
  });
  async function token(permissions: string[]) {
    return tokens.signAccessToken({
      sub: unitId,
      sid: replacementId,
      type: 'access',
      role: 'ADMIN',
      permissions,
      mustChangePassword: false,
    });
  }
  it('requires authentication for both operations', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/accommodation-units/${unitId}/deactivation-preview`)
      .expect(401);
    await request(app.getHttpServer())
      .post(`/api/v1/accommodation-units/${unitId}/deactivate`)
      .send(dto)
      .expect(401);
  });
  it.each(read)('requires preview permission %s', async (missing) => {
    await request(app.getHttpServer())
      .get(`/api/v1/accommodation-units/${unitId}/deactivation-preview`)
      .set(
        'Authorization',
        `Bearer ${await token(read.filter((permission) => permission !== missing))}`,
      )
      .expect(403);
    expect(service.preview).not.toHaveBeenCalled();
  });
  it.each(write)('requires confirmation permission %s', async (missing) => {
    await request(app.getHttpServer())
      .post(`/api/v1/accommodation-units/${unitId}/deactivate`)
      .set(
        'Authorization',
        `Bearer ${await token(write.filter((permission) => permission !== missing))}`,
      )
      .send(dto)
      .expect(403);
    expect(service.confirm).not.toHaveBeenCalled();
  });
  it('keeps default Admin authorization sufficient after removing all payment permissions', () => {
    const inventoryPermissions = roles
      .find(({ key }) => key === 'ADMIN')
      ?.permissions.filter((permission) => !permission.startsWith('payments:'));
    expect(inventoryPermissions).toEqual(
      expect.arrayContaining([...read, ...write]),
    );
  });
  it.each([false, true])(
    'allows preview and confirmation without payment authority (has hold: %s)',
    async (hasHold) => {
      const permissions = [...read, ...write];
      const hold = {
        assignmentId,
        kind: 'PAYMENT_REQUEST',
        reservationId: null,
        bookingReference: null,
        paymentRequestId: replacementId,
        paymentRequestReference: 'BPR-TEST',
        status: 'PENDING_REVIEW',
        startDate: '2026-11-01',
        endDate: '2026-11-03',
        requiredCapacity: 4,
        suggestedReplacement: {
          id: replacementId,
          code: 'D-02',
          name: 'Room 2',
        },
        blocker: null,
      };
      service.preview.mockResolvedValue({
        ...preview,
        validPaymentRequestHolds: hasHold ? [hold] : [],
      });
      service.confirm.mockResolvedValue({
        unitId,
        status: 'INACTIVE',
        replacements: hasHold
          ? [
              {
                assignmentId,
                originalUnitId: unitId,
                replacementUnitId: replacementId,
                bookingReference: null,
                paymentRequestReference: 'BPR-TEST',
              },
            ]
          : [],
      });
      const access = await token(permissions);
      await request(app.getHttpServer())
        .get(`/api/v1/accommodation-units/${unitId}/deactivation-preview`)
        .set('Authorization', `Bearer ${access}`)
        .expect(200);
      await request(app.getHttpServer())
        .post(`/api/v1/accommodation-units/${unitId}/deactivate`)
        .set('Authorization', `Bearer ${access}`)
        .send(hasHold ? dto : { ...dto, replacements: [] })
        .expect(200);
      expect(service.confirm).toHaveBeenCalled();
    },
  );
  it('does not substitute general reservation-update authority for unit-assignment authority', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/accommodation-units/${unitId}/deactivate`)
      .set(
        'Authorization',
        `Bearer ${await token(['accommodations:update', 'reservations:update'])}`,
      )
      .send(dto)
      .expect(403);
    expect(service.confirm).not.toHaveBeenCalled();
  });
  it('does not grant access to payment proof or payment-review mutations', async () => {
    const access = await token([...read, ...write]);
    await request(app.getHttpServer())
      .get(`/api/v1/booking-payment-requests/${replacementId}`)
      .set('Authorization', `Bearer ${access}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/booking-payment-requests/${replacementId}/approve`)
      .set('Authorization', `Bearer ${access}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/booking-payment-requests/${replacementId}/reject`)
      .set('Authorization', `Bearer ${access}`)
      .send({ reason: 'Test' })
      .expect(403);
  });
  it('returns a validated preview response', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/accommodation-units/${unitId}/deactivation-preview`)
      .set('Authorization', `Bearer ${await token(read)}`)
      .expect(200)
      .expect(preview);
    expect(service.preview).toHaveBeenCalledWith(unitId);
  });
  it('passes actor and approved replacements to confirmation', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/accommodation-units/${unitId}/deactivate`)
      .set('Authorization', `Bearer ${await token(write)}`)
      .send(dto)
      .expect(200);
    expect(service.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ sub: unitId }),
      unitId,
      dto,
      expect.anything(),
    );
  });
  it.each([
    { replacements: [] },
    { ...dto, reason: undefined },
    { ...dto, reason: '   ' },
    { ...dto, previewToken: 'invalid' },
    { ...dto, replacements: [dto.replacements[0], dto.replacements[0]] },
    { ...dto, cancelReservations: true },
  ])('rejects malformed approvals', async (body) => {
    await request(app.getHttpServer())
      .post(`/api/v1/accommodation-units/${unitId}/deactivate`)
      .set('Authorization', `Bearer ${await token(write)}`)
      .send(body)
      .expect(400);
    expect(service.confirm).not.toHaveBeenCalled();
  });
  it('preserves structured conflict codes and assignment IDs for the modal', async () => {
    service.confirm.mockRejectedValue(
      new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'REPLACEMENT_UNAVAILABLE',
        message: 'Refresh preview',
        assignmentIds: [assignmentId],
      }),
    );
    const response = await request(app.getHttpServer())
      .post(`/api/v1/accommodation-units/${unitId}/deactivate`)
      .set('Authorization', `Bearer ${await token(write)}`)
      .send(dto)
      .expect(409);
    expect(response.body).toMatchObject({
      code: 'REPLACEMENT_UNAVAILABLE',
      assignmentIds: [assignmentId],
      message: 'Refresh preview',
    });
  });
  afterAll(async () => app.close());
});
