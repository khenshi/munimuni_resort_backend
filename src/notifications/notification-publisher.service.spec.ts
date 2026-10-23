import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import { Prisma } from '../generated/prisma/client';
import { NotificationPublisherService } from './notification-publisher.service';
import { renderGuestNotification } from './email/guest-email';

const reservationId = 'a397bdf8-32ec-4d98-a6a8-48d93564934c';
const userId = 'd629857b-f83f-4a26-83c4-8da9ca947dc2';
const staffId = 'b629857b-f83f-4a26-83c4-8da9ca947dc2';
const eventId = 'c629857b-f83f-4a26-83c4-8da9ca947dc2';

describe('Notification publisher', () => {
  let enabled: boolean;
  let email: boolean;
  const tx = {
    reservation: { findUniqueOrThrow: jest.fn() },
    bookingPaymentRequest: { findUniqueOrThrow: jest.fn() },
    equipmentRental: { findUniqueOrThrow: jest.fn() },
    payment: { findUniqueOrThrow: jest.fn() },
    paymentRefund: { findUniqueOrThrow: jest.fn() },
    paymentSubmission: { findUniqueOrThrow: jest.fn() },
    reservationAdditionalCharge: { findUniqueOrThrow: jest.fn() },
    housekeepingTask: { findUniqueOrThrow: jest.fn() },
    staffProfile: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
    notificationEvent: { upsert: jest.fn(), findUniqueOrThrow: jest.fn() },
    staffNotification: { createMany: jest.fn() },
    notificationEmailDelivery: { upsert: jest.fn() },
  };
  const config = {
    getOrThrow: jest.fn().mockReturnValue('sender@example.com'),
    get: jest.fn((key: string) =>
      key === 'NOTIFICATIONS_ENABLED' ? enabled : email,
    ),
  };
  const service = new NotificationPublisherService(
    config as unknown as ConfigService<Environment, true>,
  );
  const db = tx as unknown as Prisma.TransactionClient;

  beforeEach(() => {
    jest.resetAllMocks();
    config.getOrThrow.mockReturnValue('sender@example.com');
    enabled = true;
    email = true;
    config.get.mockImplementation((key: string) =>
      key === 'NOTIFICATIONS_ENABLED' ? enabled : email,
    );
    tx.reservation.findUniqueOrThrow.mockResolvedValue({
      id: reservationId,
      bookingReference: 'MM-TEST',
      contactEmail: 'guest@example.com',
      status: 'CONFIRMED',
      updatedAt: new Date('2026-10-03T08:00:00Z'),
    });
    tx.user.findMany.mockResolvedValue([{ id: userId }]);
    tx.notificationEvent.upsert.mockResolvedValue({
      id: eventId,
      title: 'Booking confirmed',
      message: 'MM-TEST: booking confirmed.',
      createdAt: new Date('2026-10-03T08:00:00Z'),
    });
    tx.staffProfile.findMany.mockResolvedValue([{ id: staffId, userId }]);
  });

  it('does not touch persistence while notifications are disabled', async () => {
    enabled = false;
    await service.publish(db, {
      action: 'RESERVATION_CREATED',
      targetType: 'RESERVATION',
      targetId: reservationId,
    });
    expect(tx.reservation.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(tx.notificationEvent.upsert).not.toHaveBeenCalled();
  });

  it('snapshots confirmation fields only into the guest delivery and retains them for later retries', async () => {
    const reservation = {
      id: reservationId,
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      contactEmail: 'guest@example.com',
      status: 'CONFIRMED',
      updatedAt: new Date(),
      contactFirstName: 'Alex',
      contactLastName: 'Santos',
      startDate: new Date('2026-11-20T00:00:00Z'),
      endDate: new Date('2026-11-22T00:00:00Z'),
      packageType: 'OVERNIGHT',
      packageName: 'Family Overnight Escape',
      guestCount: 4,
      checkInTime: '14:00',
      checkOutTime: '12:00',
      totalAmount: new Prisma.Decimal('6000.00'),
      payments: [
        { amount: new Prisma.Decimal('3000.00'), voidedAt: null, refunds: [] },
      ],
      additionalCharges: [],
      financialAdjustments: [],
      settlements: [],
      accommodationRequirements: [
        {
          accommodationTypeName: 'Ocean Villa',
          quantity: 1,
          unitAssignments: [
            { accommodationUnit: { name: 'Villa One', code: 'VILLA-01' } },
          ],
        },
      ],
      internalNotes: 'PRIVATE STAFF NOTE',
      contactPhone: 'PRIVATE PHONE',
    };
    tx.reservation.findUniqueOrThrow.mockResolvedValue(reservation);
    await service.publish(db, {
      action: 'RESERVATION_CREATED',
      targetType: 'RESERVATION',
      targetId: reservationId,
    });
    const [queued] = tx.notificationEmailDelivery.upsert.mock.calls[0] as [
      {
        create: { subject: string; body: string };
      },
    ];
    const delivery = queued.create;
    const savedBody = delivery.body;
    reservation.contactFirstName = 'Changed';
    reservation.payments[0].amount = new Prisma.Decimal('6000.00');
    reservation.accommodationRequirements[0].accommodationTypeName =
      'Changed type';
    const result = renderGuestNotification({
      ...delivery,
      createdAt: new Date(),
      event: { type: 'BOOKING_CONFIRMED', title: 'Booking confirmed' },
    });
    expect(result.text).toContain('Guest name: Alex Santos');
    expect(result.text).toContain('Ocean Villa');
    expect(result.text).toContain('Alex Santos · 4 guests');
    expect(result.text).toContain('2:00 PM');
    expect(delivery.body).not.toMatch(/\(Philippine time\)|Villa One|VILLA-01/);
    expect(result.text).toContain('Accommodation: Ocean Villa × 1');
    expect(result.text).toContain('Balance due: PHP 3,000.00');
    expect(result.text).toContain('Payment recorded: PHP 3,000.00');
    expect(delivery.body).toBe(savedBody);
    expect(delivery.body).not.toMatch(/PRIVATE STAFF NOTE|PRIVATE PHONE/);
    expect(
      JSON.stringify(tx.notificationEvent.upsert.mock.calls),
    ).not.toContain('Alex Santos');
  });

  it('uses the same confirmation key across creation and auto-confirmation, with unique recipients and one delivery', async () => {
    for (const action of ['RESERVATION_CREATED', 'reservation.auto_confirmed'])
      await service.publish(db, {
        action,
        targetType: 'RESERVATION',
        targetId: reservationId,
      });
    const keys = tx.notificationEvent.upsert.mock.calls.map(
      ([input]) =>
        (input as { where: { deduplicationKey: string } }).where
          .deduplicationKey,
    );
    expect(new Set(keys).size).toBe(1);
    expect(tx.staffNotification.createMany).toHaveBeenCalledWith({
      data: [{ eventId, userId, requiredPermission: 'reservations:read' }],
      skipDuplicates: true,
    });
    expect(tx.notificationEmailDelivery.upsert).toHaveBeenCalledWith({
      where: { eventId_recipientKey: { eventId, recipientKey: 'guest' } },
      update: {},
      create: expect.objectContaining({
        eventId,
        recipient: 'guest@example.com',
        sender: 'sender@example.com',
        subject: 'MuniMuni: Booking confirmed',
      }) as unknown,
    });
  });

  it('selects live staff by payment-review permission, without copying private audit details', async () => {
    tx.bookingPaymentRequest.findUniqueOrThrow.mockResolvedValue({
      reference: 'REQ-TEST',
      status: 'PENDING_REVIEW',
      checkoutHold: { contactEmail: 'guest@example.com' },
    });
    await service.publish(db, {
      action: 'booking_payment_request.submitted',
      targetType: 'BOOKING_PAYMENT_REQUEST',
      targetId: reservationId,
      details: {
        fingerprint: 'private',
        publicId: 'secret-proof',
        internalNotes: 'private-note',
      },
    });
    expect(tx.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'ACTIVE',
          role: {
            rolePermissions: {
              some: { permission: { key: 'payments:review' } },
            },
          },
        },
      }),
    );
    const serialized = JSON.stringify(tx.notificationEvent.upsert.mock.calls);
    expect(serialized).toContain('not confirmed');
    expect(serialized).not.toContain('private-note');
    expect(serialized).not.toContain('secret-proof');
    expect(serialized).not.toContain('fingerprint');
  });

  it('retains staff notifications when a walk-in has no guest email', async () => {
    tx.reservation.findUniqueOrThrow.mockResolvedValue({
      bookingReference: 'MM-TEST',
      contactEmail: null,
      status: 'CONFIRMED',
      updatedAt: new Date(),
    });
    await service.publish(db, {
      action: 'RESERVATION_CREATED',
      targetType: 'RESERVATION',
      targetId: reservationId,
    });
    expect(tx.staffNotification.createMany).toHaveBeenCalled();
    expect(tx.notificationEmailDelivery.upsert).not.toHaveBeenCalled();
  });

  it('leaves guest delivery unqueued when email is disabled', async () => {
    email = false;
    await service.publish(db, {
      action: 'reservation.checked_in',
      targetType: 'RESERVATION',
      targetId: reservationId,
    });
    expect(tx.staffNotification.createMany).toHaveBeenCalled();
    expect(tx.notificationEmailDelivery.upsert).not.toHaveBeenCalled();
  });

  it('retains staff notifications when the email provider is disabled', async () => {
    config.getOrThrow.mockImplementation((key: string) =>
      key === 'EMAIL_PROVIDER' ? 'disabled' : 'sender@example.com',
    );
    await service.publish(db, {
      action: 'reservation.checked_in',
      targetType: 'RESERVATION',
      targetId: reservationId,
    });
    expect(tx.staffNotification.createMany).toHaveBeenCalled();
    expect(tx.notificationEmailDelivery.upsert).not.toHaveBeenCalled();
  });

  it('announces cancellation explicitly', async () => {
    tx.reservation.findUniqueOrThrow.mockResolvedValue({
      bookingReference: 'MM-TEST',
      contactEmail: 'guest@example.com',
      status: 'CANCELLED',
      updatedAt: new Date(),
    });
    await service.publish(db, {
      action: 'RESERVATION_STATUS_UPDATED',
      targetType: 'RESERVATION',
      targetId: reservationId,
    });
    expect(tx.notificationEvent.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          title: 'Booking cancelled',
        }) as unknown,
      }),
    );
  });

  it('ignores unchanged accommodation assignments', async () => {
    await service.publish(db, {
      action: 'RESERVATION_UNITS_ASSIGNED',
      targetType: 'RESERVATION',
      targetId: reservationId,
      details: { beforeUnitIds: ['a', 'b'], afterUnitIds: ['b', 'a'] },
    });
    expect(tx.notificationEvent.upsert).not.toHaveBeenCalled();
  });

  it('formats payment amounts from the authoritative ledger record', async () => {
    tx.payment.findUniqueOrThrow.mockResolvedValue({
      reservationId,
      reference: 'PAY-TEST',
      amount: new Prisma.Decimal('123.45'),
    });
    await service.publish(db, {
      action: 'payment.recorded',
      targetType: 'PAYMENT',
      targetId: eventId,
      details: { amount: '999999.00' },
    });
    expect(JSON.stringify(tx.notificationEvent.upsert.mock.calls)).toContain(
      '123.45',
    );
    expect(
      JSON.stringify(tx.notificationEvent.upsert.mock.calls),
    ).not.toContain('999999');
  });

  it('creates only personal inbox records for affected roster staff and never staff emails', async () => {
    await service.schedule(db, eventId, 2, [staffId, staffId]);
    expect(tx.staffProfile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: [staffId] },
          status: 'ACTIVE',
          user: { status: 'ACTIVE' },
        },
      }),
    );
    expect(tx.staffNotification.createMany).toHaveBeenCalledWith({
      data: [{ eventId, userId, staffScopeId: staffId }],
      skipDuplicates: true,
    });
    expect(tx.notificationEmailDelivery.upsert).not.toHaveBeenCalled();
  });

  it('skips staff profiles with no linked login account', async () => {
    tx.staffProfile.findMany.mockResolvedValue([{ id: staffId, userId: null }]);
    await service.schedule(db, eventId, 1, [staffId]);
    expect(tx.notificationEvent.upsert).not.toHaveBeenCalled();
  });

  it('notifies new and previous assignees without sending staff email', async () => {
    const previous = 'previous-staff';
    tx.housekeepingTask.findUniqueOrThrow.mockResolvedValue({
      id: eventId,
      updatedAt: new Date(),
      assignedToStaffId: staffId,
      accommodationUnit: { code: 'ROOM-1' },
    });
    tx.staffProfile.findMany.mockResolvedValue([
      { id: staffId, userId },
      { id: previous, userId: 'previous-user' },
    ]);
    await service.publish(db, {
      action: 'HOUSEKEEPING_TASK_ASSIGNED',
      targetType: 'HOUSEKEEPING_TASK',
      targetId: eventId,
      details: { before: previous, after: staffId },
    });
    expect(tx.notificationEvent.upsert).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tx.notificationEvent.upsert.mock.calls)).toContain(
      'TASK_UNASSIGNED',
    );
    expect(tx.notificationEmailDelivery.upsert).not.toHaveBeenCalled();
  });

  it('propagates outbox persistence failures to the owning transaction', async () => {
    tx.notificationEmailDelivery.upsert.mockRejectedValue(
      new Error('outbox unavailable'),
    );
    await expect(
      service.publish(db, {
        action: 'RESERVATION_CREATED',
        targetType: 'RESERVATION',
        targetId: reservationId,
      }),
    ).rejects.toThrow('outbox unavailable');
  });
  it('keeps rental-payment notifications separate from reservation settlement', async () => {
    tx.equipmentRental.findUniqueOrThrow.mockResolvedValue({
      reservationId,
      status: 'ISSUED',
      reference: 'RENT-TEST',
    });
    await service.publish(db, {
      action: 'equipment_rental.payment_recorded',
      targetType: 'EQUIPMENT_RENTAL',
      targetId: eventId,
    });
    expect(tx.notificationEvent.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          title: 'Rental payment recorded',
          resourceType: 'EQUIPMENT_RENTAL',
          resourceId: eventId,
        }) as unknown,
      }),
    );
    expect(JSON.stringify(tx.user.findMany.mock.calls)).toContain(
      'rentals:read',
    );
  });
  it('fans out guest request emails to authorized reviewers and both contact addresses', async () => {
    tx.user.findMany.mockResolvedValue([
      { id: userId, email: 'reviewer@example.com' },
    ]);
    tx.notificationEvent.findUniqueOrThrow.mockResolvedValue({
      id: eventId,
      createdAt: new Date('2026-10-23T08:15:00Z'),
    });
    await service.bookingChange(tx as unknown as Prisma.TransactionClient, {
      reservationId,
      reference: 'MUNI-A1B2C3D4E5F60708',
      changeId: eventId,
      type: 'BOOKING_CHANGE_SUBMITTED',
      message: 'A guest request needs review.',
      emails: ['guest@example.com', 'old@example.com'],
      reviewers: true,
    });
    expect(tx.notificationEmailDelivery.upsert).toHaveBeenCalledTimes(3);
    const deliveries = tx.notificationEmailDelivery.upsert.mock.calls.map(
      ([input]) =>
        (input as { create: { recipient: string; body: string } }).create,
    );
    for (const address of ['guest@example.com', 'old@example.com']) {
      expect(
        deliveries.find((delivery) => delivery.recipient === address)?.body,
      ).toMatch(/^Muni-Muni Beach Resort\n\n/);
    }
    expect(
      deliveries.find(
        (delivery) => delivery.recipient === 'reviewer@example.com',
      )?.body,
    ).toBe('MUNI-A1B2C3D4E5F60708: A guest request needs review.');
    expect(tx.notificationEmailDelivery.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          reviewerUserId: userId,
          recipient: 'reviewer@example.com',
        }) as unknown,
      }) as unknown,
    );
    expect(tx.staffNotification.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          {
            eventId,
            userId,
            requiredPermission: 'reservations:review_requests',
          },
        ],
      }) as unknown,
    );
  });
});
