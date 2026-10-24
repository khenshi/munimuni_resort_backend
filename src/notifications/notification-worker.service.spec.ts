import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { Environment } from '../config/environment.schema';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationWorkerService } from './notification-worker.service';
import {
  createGuestEmailBody,
  renderGuestNotification,
} from './email/guest-email';

describe('Notification outbox worker', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();
  const db = {
    user: { findFirst: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    notificationEmailDelivery: {
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const config = { get: jest.fn(), getOrThrow: jest.fn() };
  const logger = { warn: jest.fn() };
  const service = new NotificationWorkerService(
    db as unknown as PrismaService,
    config as unknown as ConfigService<Environment, true>,
    logger as unknown as PinoLogger,
  );
  const record = {
    id: 'delivery-id',
    attempts: 1,
    leaseId: 'lease-id',
    recipient: 'guest@example.com',
    sender: 'snapshotted-sender@example.com',
    subject: 'MuniMuni: Booking confirmed',
    body: createGuestEmailBody(
      'Your booking is confirmed.',
      new Date('2026-10-23T08:15:00Z'),
    ),
    createdAt: new Date(),
    event: {
      type: 'BOOKING_CONFIRMED',
      title: 'Booking confirmed',
      message: 'Your booking is confirmed.',
    },
  };
  beforeEach(() => {
    jest.resetAllMocks();
    global.fetch = fetchMock;
    config.get.mockReturnValue(true);
    config.getOrThrow.mockImplementation((key: string) =>
      key === 'RESEND_API_KEY' ? 'provider-secret' : 'sender@example.com',
    );
    db.$transaction.mockImplementation(
      (operation: (tx: typeof db) => Promise<unknown>) => operation(db),
    );
    db.$queryRaw.mockResolvedValue([{ id: record.id }]);
    db.notificationEmailDelivery.findUniqueOrThrow.mockResolvedValue({
      ...record,
      attempts: 0,
    });
    db.notificationEmailDelivery.update.mockResolvedValue(record);
    db.notificationEmailDelivery.updateMany.mockResolvedValue({ count: 1 });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      body: { cancel: jest.fn().mockResolvedValue(undefined) },
    });
  });
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('claims with a row lock and lease, then sends outside the transaction with stable provider idempotency', async () => {
    await service.processOne();
    const sql = (db.$queryRaw.mock.calls[0] as [TemplateStringsArray])[0];
    expect(sql.join('')).toContain('FOR UPDATE SKIP LOCKED');
    expect(db.notificationEmailDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          attempts: { increment: 1 },
          status: 'SENDING',
          leaseUntil: expect.any(Date) as unknown,
        }) as unknown,
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        headers: expect.objectContaining({
          'Idempotency-Key': 'notification/delivery-id',
        }) as unknown,
        signal: expect.any(AbortSignal) as unknown,
      }),
    );
    expect(
      db.notificationEmailDelivery.update.mock.invocationCallOrder[0],
    ).toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
    expect(db.notificationEmailDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: record.id, leaseId: record.leaseId, status: 'SENDING' },
        data: expect.objectContaining({ status: 'ACCEPTED' }) as unknown,
      }),
    );
  });

  it.each([429, 500])(
    'retries temporary provider status %s without exposing provider bodies or recipient addresses',
    async (status) => {
      fetchMock.mockResolvedValue({
        ok: false,
        status,
        body: { cancel: jest.fn() },
      });
      await service.processOne();
      expect(db.notificationEmailDelivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'PENDING',
            leaseId: null,
          }) as unknown,
        }),
      );
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
        record.recipient,
      );
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
        'provider-secret',
      );
    },
  );

  it('retries timeouts and transport failures', async () => {
    fetchMock.mockRejectedValue(
      new Error('timeout with sensitive provider body'),
    );
    await service.processOne();
    expect(
      JSON.stringify(db.notificationEmailDelivery.updateMany.mock.calls),
    ).toContain('PENDING');
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('sensitive');
  });

  it('stops retrying invalid recipient/provider requests', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      body: { cancel: jest.fn() },
    });
    await service.processOne();
    expect(
      JSON.stringify(db.notificationEmailDelivery.updateMany.mock.calls),
    ).toContain('FAILED');
  });

  it('exhausts the sixth failed attempt and clears its lease', async () => {
    db.notificationEmailDelivery.findUniqueOrThrow.mockResolvedValue({
      ...record,
      attempts: 5,
    });
    db.notificationEmailDelivery.update.mockResolvedValue({
      ...record,
      attempts: 6,
    });
    fetchMock.mockRejectedValue(new Error('timeout'));
    await service.processOne();
    expect(
      JSON.stringify(db.notificationEmailDelivery.updateMany.mock.calls),
    ).toContain('FAILED');
  });

  it('recovers expired leases but does not exceed the attempt budget after a worker crash', async () => {
    db.notificationEmailDelivery.findUniqueOrThrow.mockResolvedValue({
      ...record,
      attempts: 6,
    });
    await service.processOne();
    expect(db.notificationEmailDelivery.update).toHaveBeenCalledWith({
      where: { id: record.id },
      data: { status: 'FAILED', leaseId: null, leaseUntil: null },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not send when disabled or no work is available', async () => {
    config.get.mockReturnValue(false);
    await service.processOne();
    expect(db.$transaction).not.toHaveBeenCalled();
    config.get.mockReturnValue(true);
    db.$queryRaw.mockResolvedValue([]);
    await service.processOne();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not inspect the email outbox when the provider is disabled', async () => {
    config.getOrThrow.mockImplementation((key: string) =>
      key === 'EMAIL_PROVIDER' ? 'disabled' : 'sender@example.com',
    );

    await service.processOne();

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('expires old work before Resend idempotency protection can lapse after an outage', async () => {
    db.notificationEmailDelivery.findUniqueOrThrow.mockResolvedValue({
      ...record,
      createdAt: new Date(Date.now() - 23 * 60 * 60 * 1000),
    });
    await service.processOne();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.notificationEmailDelivery.update).toHaveBeenCalledWith({
      where: { id: record.id },
      data: { status: 'FAILED', leaseId: null, leaseUntil: null },
    });
  });
  it('sends the snapshotted envelope even if sender configuration has changed', async () => {
    await service.processOne();
    const options = (fetchMock.mock.calls[0] as [string, { body: string }])[1];
    expect(JSON.parse(options.body)).toEqual({
      from: record.sender,
      to: [record.recipient],
      subject: record.subject,
      text: renderGuestNotification(record).text,
      html: renderGuestNotification(record).html,
    });
  });
  it('preserves the exact text-only provider payload for legacy queued retries', async () => {
    db.notificationEmailDelivery.update.mockResolvedValue({
      ...record,
      body: 'Legacy text already attempted.',
    });
    await service.processOne();
    const options = (fetchMock.mock.calls[0] as [string, { body: string }])[1];
    expect(JSON.parse(options.body)).toEqual({
      from: record.sender,
      to: [record.recipient],
      subject: record.subject,
      text: 'Legacy text already attempted.',
    });
  });
  it('respects a numeric Retry-After delay for rate-limited delivery', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      headers: { get: () => '120' },
      body: { cancel: jest.fn() },
    });
    const started = Date.now();
    await service.processOne();
    const result = (
      db.notificationEmailDelivery.updateMany.mock.calls[0] as [
        { data: { nextAttemptAt: Date } },
      ]
    )[0];
    expect(result.data.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
      started + 120000,
    );
  });
  it('suppresses a queued reviewer email after permission removal', async () => {
    db.notificationEmailDelivery.update.mockResolvedValue({
      ...record,
      reviewerUserId: 'reviewer-id',
    });
    db.user.findFirst.mockResolvedValue(null);
    await service.processOne();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.notificationEmailDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: 'FAILED', leaseId: null, leaseUntil: null },
      }) as unknown,
    );
  });
  it('requires live reviewer permission and the originally addressed email before sending', async () => {
    db.notificationEmailDelivery.update.mockResolvedValue({
      ...record,
      reviewerUserId: 'reviewer-id',
    });
    db.user.findFirst.mockResolvedValue({ id: 'reviewer-id' });
    await service.processOne();
    expect(db.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          email: record.recipient,
          role: {
            rolePermissions: {
              some: { permission: { key: 'reservations:review_requests' } },
            },
          },
        }) as unknown,
      }) as unknown,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const options = (fetchMock.mock.calls[0] as [string, { body: string }])[1];
    expect(JSON.parse(options.body)).toEqual({
      from: record.sender,
      to: [record.recipient],
      subject: record.subject,
      text: record.body,
    });
  });
});
