import { quoteBookingFee } from './booking-fees';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { BookingManagementService } from './booking-management.service';
import { PrismaService } from '../prisma/prisma.service';
import { Environment } from '../config/environment.schema';
import { ReservationsService } from '../reservations/reservations.service';
import { AuditService } from '../audit/audit.service';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import { SettingsService } from '../settings/settings.service';
import { GuestProfilesService } from '../guests/guest-profiles.service';
import { BookingChange, Prisma } from '../generated/prisma/client';
import {
  DirectBookingChangeDto,
  GuestBookingChangeResponseDto,
} from './dto/booking-management.dto';

const staffId = randomUUID();
const id = randomUUID(),
  packageId = randomUUID(),
  changeId = randomUUID();
const decimal = (s: string) => new Prisma.Decimal(s);
function booking() {
  return {
    id,
    bookingReference: 'MUNI-A1B2C3D4E5F60708',
    bookingType: 'ADVANCE_RESERVATION',
    bookingVersion: 0,
    status: 'CONFIRMED',
    packageId,
    packageName: 'Saved package',
    packageType: 'DAY_TOUR',
    pricingMode: 'FIXED',
    packageBasePrice: decimal('1000'),
    entrancePricePerGuest: decimal('100'),
    includedGuests: 2,
    startDate: new Date('2030-01-01'),
    endDate: new Date('2030-01-02'),
    guestCount: 2,
    contactFirstName: 'Guest',
    contactLastName: 'Person',
    contactEmail: 'guest@example.com',
    contactPhone: '+639171234567',
    specialRequests: null,
    checkInTime: '08:00',
    checkOutTime: '17:00',
    pricingBreakdown: null,
    discountAmount: decimal('0'),
    voucherSnapshot: null,
    packageSubtotal: decimal('1000'),
    entranceSubtotal: decimal('0'),
    extrasSubtotal: decimal('0'),
    chargedEntranceGuestCount: 0,
    totalAmount: decimal('1000'),
    extras: [],
    inclusions: [],
    accommodationRequirements: [],
    occupants: [],
    additionalCharges: [],
    financialAdjustments: [],
    settlements: [],
    payments: [{ amount: decimal('1000'), voidedAt: null, refunds: [] }],
  } as unknown as Parameters<BookingManagementService['snapshot']>[0];
}
function change(overrides: Partial<BookingChange> = {}): BookingChange {
  return {
    id: changeId,
    reservationId: id,
    kind: 'CANCELLATION',
    status: 'PENDING',
    source: 'GUEST',
    bookingVersion: 0,
    proposal: {},
    paymentOption: null,
    refundTiming: null,
    paymentRequiredAmount: null,
    paymentFullAmount: null,
    paymentDueAt: null,
    cutoffDays: null,
    cutoffAt: null,
    approvedAt: null,
    approvedByUserId: null,
    feeQuote: null,
    guestReason: 'Plans changed',
    internalReason: null,
    guestMessage: null,
    actorUserId: null,
    idempotencyKey: randomUUID(),
    fingerprint: 'f'.repeat(64),
    decisionKey: null,
    decisionFingerprint: null,
    createdAt: new Date(),
    decidedAt: null,
    ...overrides,
  };
}
describe('Booking management workflow', () => {
  let b = booking();
  let cases: BookingChange[] = [];
  let state: Record<string, unknown> | null = null;
  const tx = {
    $queryRaw: jest.fn(),
    reservation: {
      findUnique: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
      findFirst: jest.fn(),
    },
    bookingManagement: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      upsert: jest.fn(),
    },
    bookingChangePreview: { findUnique: jest.fn(), create: jest.fn() },
    bookingChange: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    bookingSettlement: { findUnique: jest.fn(), create: jest.fn() },
    bookingFinancialAdjustment: { create: jest.fn() },
    bookingRevision: { findUnique: jest.fn(), create: jest.fn() },
    reservationUnitAssignment: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    reservationAccommodationRequirement: {
      deleteMany: jest.fn(),
      create: jest.fn(),
    },
    reservationExtra: { deleteMany: jest.fn() },
    reservationPackageInclusion: { deleteMany: jest.fn() },
    package: { findUnique: jest.fn() },
    bookingExtra: { findMany: jest.fn() },
    bookingPaymentRequest: { aggregate: jest.fn(), findMany: jest.fn() },
    checkoutHold: { aggregate: jest.fn() },
    accommodationUnit: { findMany: jest.fn() },
  };
  const db = { ...tx, $transaction: jest.fn() };
  const config = { get: jest.fn(), getOrThrow: jest.fn() };
  const reservations = {
    preparePaymentRequest: jest.fn(),
    expireStaleCheckoutHolds: jest.fn(),
    selectUnitsForSnapshot: jest.fn(),
    consumeVoucherForReservation: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const notifications = { bookingChange: jest.fn() };
  const settings = { get: jest.fn() };
  const profiles = { findOrCreateForBooking: jest.fn() };
  const service = new BookingManagementService(
    db as unknown as PrismaService,
    config as unknown as ConfigService<Environment, true>,
    reservations as unknown as ReservationsService,
    audit as unknown as AuditService,
    notifications as unknown as NotificationPublisherService,
    settings as unknown as SettingsService,
    profiles as unknown as GuestProfilesService,
  );
  const decision = () => ({
    internalReason: 'External agreement recorded',
    guestMessage: 'Your booking was updated.',
    agreedRefundAmount: '1000.00',
    idempotencyKey: randomUUID(),
    previewToken: 'a'.repeat(64),
    acknowledgeFees: true as const,
  });
  beforeEach(() => {
    jest.resetAllMocks();
    b = booking();
    cases = [];
    state = null;
    config.get.mockReturnValue(true);
    config.getOrThrow.mockReturnValue('a-dedicated-booking-management-secret');
    db.$transaction.mockImplementation(
      async (fn: (t: typeof tx) => Promise<unknown>) => {
        const previous = {
          ...b,
          financialAdjustments: [...b.financialAdjustments],
          settlements: [...b.settlements],
        };
        const rows = cases.map((x) => ({ ...x }));
        try {
          return await fn(tx);
        } catch (e) {
          b = previous;
          cases = rows;
          throw e;
        }
      },
    );
    tx.$queryRaw.mockResolvedValue([]);
    tx.reservation.findUnique.mockImplementation(() => Promise.resolve(b));
    tx.reservation.findFirst.mockResolvedValue({ id });
    tx.reservation.update.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => {
        const version = b.bookingVersion;
        if (data.status) b.status = data.status as typeof b.status;
        if (data.totalAmount)
          b.totalAmount = decimal(data.totalAmount as string);
        if (data.contactEmail !== undefined)
          b.contactEmail = data.contactEmail as string | null;
        if (data.bookingVersion) b.bookingVersion = version + 1;
        return Promise.resolve(b);
      },
    );
    tx.bookingChange.findUnique.mockImplementation(
      ({ where }: { where: { id?: string; idempotencyKey?: string } }) =>
        Promise.resolve(
          cases.find((c) =>
            where.id
              ? c.id === where.id
              : c.idempotencyKey === where.idempotencyKey,
          ) ?? null,
        ),
    );
    tx.bookingChange.findUniqueOrThrow.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve(cases.find((c) => c.id === where.id)),
    );
    tx.bookingChange.findFirst.mockResolvedValue(null);
    tx.bookingChange.findMany.mockResolvedValue([]);
    tx.bookingChange.count.mockResolvedValue(0);
    tx.bookingPaymentRequest.findMany.mockResolvedValue([]);
    tx.checkoutHold.aggregate.mockResolvedValue({ _sum: { guestCount: 0 } });
    tx.bookingChange.create.mockImplementation(
      ({ data }: { data: Partial<BookingChange> }) => {
        const c = change({ ...data, id: randomUUID() });
        cases.push(c);
        return Promise.resolve(c);
      },
    );
    tx.bookingChange.update.mockImplementation(
      ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<BookingChange>;
      }) => {
        const c = cases.find((c) => c.id === where.id)!;
        Object.assign(c, data);
        return Promise.resolve(c);
      },
    );
    tx.bookingSettlement.findUnique.mockResolvedValue(null);
    tx.bookingSettlement.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => {
        const s = {
          ...data,
          id: randomUUID(),
          agreedAmount: decimal(data.agreedAmount as string),
          retainedFee: decimal(data.retainedFee as string),
          refunds: [],
        };
        b.settlements.push(s as unknown as (typeof b.settlements)[number]);
        return Promise.resolve(s);
      },
    );
    tx.bookingFinancialAdjustment.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => {
        b.financialAdjustments.push(
          data as unknown as (typeof b.financialAdjustments)[number],
        );
        return Promise.resolve(data);
      },
    );
    tx.bookingRevision.findUnique.mockResolvedValue({ id: randomUUID() });
    tx.bookingChangePreview.findUnique.mockResolvedValue({
      reservationId: id,
      bookingVersion: 0,
      kind: 'CANCELLATION',
      guest: false,
      expiresAt: new Date(Date.now() + 900000),
      proposal: {},
    });
    tx.bookingManagement.findUnique.mockImplementation(() =>
      Promise.resolve(state),
    );
    tx.bookingManagement.update.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => {
        if (state)
          for (const [k, v] of Object.entries(data))
            state[k] =
              typeof v === 'object' && v && 'increment' in v
                ? Number(state[k]) + Number(v.increment)
                : v;
        return Promise.resolve(state);
      },
    );
    tx.package.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      maxGuests: null,
    });
    tx.accommodationUnit.findMany.mockResolvedValue([]);
    tx.reservationUnitAssignment.findMany.mockResolvedValue([]);
    tx.reservationUnitAssignment.createMany.mockResolvedValue({ count: 0 });
    tx.reservation.aggregate.mockResolvedValue({ _sum: { guestCount: 0 } });
    tx.bookingPaymentRequest.aggregate.mockResolvedValue({
      _sum: { guestCount: 0 },
    });
    tx.bookingExtra.findMany.mockResolvedValue([]);
    settings.get.mockResolvedValue({
      dayTourDailyCapacity: 100,
      bookingChangePaymentWindowMinutes: 30,
    });
    reservations.selectUnitsForSnapshot.mockResolvedValue([]);
    profiles.findOrCreateForBooking.mockResolvedValue({ id: randomUUID() });
  });
  it('keeps pending proposals separate from the booking and notifies reviewers', async () => {
    const token = 'b'.repeat(64);
    state = {
      reservationId: id,
      email: b.contactEmail,
      tokenHash: service.hash(token),
      tokenExpiresAt: new Date(Date.now() + 900000),
    };
    tx.bookingChangePreview.findUnique.mockResolvedValue({
      reservationId: id,
      bookingVersion: 0,
      kind: 'CANCELLATION',
      guest: true,
      feeQuote: quoteBookingFee(
        'CANCELLATION',
        decimal('0'),
        decimal('1000'),
        decimal('0'),
      ),
      expiresAt: new Date(Date.now() + 900000),
      proposal: {},
    });
    await service.submit(token, {
      previewToken: 'a'.repeat(64),
      acknowledgeFees: true as const,
      reason: 'Change of plans',
      idempotencyKey: randomUUID(),
    });
    expect(tx.reservation.update).not.toHaveBeenCalled();
    expect(tx.reservationUnitAssignment.updateMany).not.toHaveBeenCalled();
    expect(notifications.bookingChange).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        reviewers: true,
        type: 'BOOKING_CHANGE_SUBMITTED',
      }) as unknown,
    );
  });
  it('rejects a second unresolved guest request', async () => {
    const token = 'b'.repeat(64);
    state = {
      reservationId: id,
      email: b.contactEmail,
      tokenHash: service.hash(token),
      tokenExpiresAt: new Date(Date.now() + 900000),
    };
    tx.bookingChange.count.mockResolvedValue(1);
    await expect(
      service.submit(token, {
        previewToken: 'a'.repeat(64),
        acknowledgeFees: true as const,
        reason: 'Change of plans',
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toThrow('unresolved');
    expect(tx.bookingChange.create).not.toHaveBeenCalled();
  });
  it('cancels a staff-initiated booking atomically with no fee and no payout', async () => {
    const result = await service.apply(
      id,
      null,
      decision(),
      staffId,
      'CANCELLATION',
    );
    expect(result.status).toBe('APPROVED');
    expect(b.status).toBe('CANCELLED');
    expect(b.bookingVersion).toBe(1);
    expect(b.settlements[0].agreedAmount.toFixed(2)).toBe('1000.00');
    expect(b.settlements[0].retainedFee.toFixed(2)).toBe('0.00');
    expect(b.financialAdjustments[0].amount.toFixed(2)).toBe('-1000.00');
    expect(tx.bookingManagement.updateMany).toHaveBeenCalled();
    expect(tx.bookingRevision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          version: 1,
          source: 'STAFF',
        }) as unknown,
      }) as unknown,
    );
  });
  it.each(['CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'REJECTED'])(
    'blocks changes to %s',
    async (status) => {
      b.status = status as typeof b.status;
      await expect(
        service.apply(id, null, decision(), staffId, 'CANCELLATION'),
      ).rejects.toThrow('before check-in');
      expect(b.settlements).toHaveLength(0);
    },
  );
  it('rejects refunds exceeding net payments and rolls back the action', async () => {
    await expect(
      service.apply(
        id,
        null,
        { ...decision(), agreedRefundAmount: '1000.01' },
        staffId,
        'CANCELLATION',
      ),
    ).rejects.toThrow('refundable excess');
    expect(b.status).toBe('CONFIRMED');
    expect(cases).toHaveLength(0);
  });
  it('does not allocate money already promised by a previous settlement twice', async () => {
    b.settlements.push({
      agreedAmount: decimal('600'),
      refunds: [],
    } as unknown as (typeof b.settlements)[number]);
    await expect(
      service.apply(id, null, decision(), staffId, 'CANCELLATION'),
    ).rejects.toThrow('refundable excess');
  });
  it('rolls back business state when audit recording fails', async () => {
    audit.record.mockRejectedValue(new Error('audit unavailable'));
    await expect(
      service.apply(id, null, decision(), staffId, 'CANCELLATION'),
    ).rejects.toThrow('audit unavailable');
    expect(b.status).toBe('CONFIRMED');
    expect(b.settlements).toHaveLength(0);
    expect(b.financialAdjustments).toHaveLength(0);
  });
  it('rolls back business state when notification persistence fails', async () => {
    notifications.bookingChange.mockRejectedValue(
      new Error('outbox unavailable'),
    );
    await expect(
      service.apply(id, null, decision(), staffId, 'CANCELLATION'),
    ).rejects.toThrow('outbox unavailable');
    expect(b.status).toBe('CONFIRMED');
  });
  it.each([
    ['500.00', false, [], '500.00'],
    ['1000.00', true, ['booking-fees:waive'], '0.00'],
  ])(
    'approves a saved guest cancellation refund %s with waiver %s',
    async (refund, waive, permissions, fee) => {
      cases = [
        change({
          feeQuote: quoteBookingFee(
            'CANCELLATION',
            decimal('500'),
            decimal('1000'),
            decimal('0'),
          ),
        }),
      ];
      await service.apply(
        null,
        changeId,
        {
          ...decision(),
          agreedRefundAmount: refund,
          waiveFee: waive,
          ...(waive ? { waiverReason: 'Service recovery' } : {}),
        },
        staffId,
        undefined,
        permissions,
      );
      expect(b.settlements[0].retainedFee.toFixed(2)).toBe(fee);
      expect(tx.bookingSettlement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            appliedFee: decimal(fee),
            configuredFee: decimal('500'),
            waivedFee: decimal(waive ? '500' : '0'),
          }) as unknown,
        }),
      );
    },
  );
  it('rejects an unauthorized waiver and preserves the request', async () => {
    cases = [
      change({
        feeQuote: quoteBookingFee(
          'CANCELLATION',
          decimal('500'),
          decimal('1000'),
          decimal('0'),
        ),
      }),
    ];
    await expect(
      service.apply(
        null,
        changeId,
        {
          ...decision(),
          agreedRefundAmount: '1000.00',
          waiveFee: true,
          waiverReason: 'Courtesy',
        },
        staffId,
      ),
    ).rejects.toThrow('waiver permission');
    expect(b.settlements).toHaveLength(0);
  });
  it('rejects undisclosed reductions in the guest net refund', async () => {
    cases = [
      change({
        feeQuote: quoteBookingFee(
          'CANCELLATION',
          decimal('200'),
          decimal('1000'),
          decimal('0'),
        ),
      }),
    ];
    await expect(
      service.apply(
        null,
        changeId,
        { ...decision(), agreedRefundAmount: '500.00' },
        staffId,
      ),
    ).rejects.toThrow('server-calculated net refund');
    expect(b.settlements).toHaveLength(0);
  });
  it('requires a fresh quote when payments change after guest submission', async () => {
    cases = [
      change({
        feeQuote: quoteBookingFee(
          'CANCELLATION',
          decimal('500'),
          decimal('1000'),
          decimal('0'),
        ),
      }),
    ];
    b.payments[0].amount = decimal('1200');
    await expect(
      service.apply(null, changeId, decision(), staffId),
    ).rejects.toThrow('Financial quote changed');
    expect(b.status).toBe('CONFIRMED');
  });
  it('keeps direct staff cancellation fee-free with the new quoted workflow', async () => {
    tx.bookingChangePreview.findUnique.mockResolvedValue({
      reservationId: id,
      bookingVersion: 0,
      kind: 'CANCELLATION',
      guest: false,
      expiresAt: new Date(Date.now() + 900000),
      proposal: {},
      feeQuote: quoteBookingFee(
        'CANCELLATION',
        decimal('0'),
        decimal('1000'),
        decimal('0'),
      ),
    });
    await service.apply(
      id,
      null,
      { ...decision(), agreedRefundAmount: '1000.00' },
      staffId,
      'CANCELLATION',
    );
    expect(b.settlements[0].retainedFee.toFixed(2)).toBe('0.00');
  });
  it('rejects stale guest approval without replacing its proposal', async () => {
    cases = [change()];
    b.bookingVersion = 1;
    await expect(
      service.apply(null, changeId, decision(), staffId),
    ).rejects.toThrow('after request');
    expect(cases[0].status).toBe('PENDING');
  });
  it('rejects a direct amendment while another change is unresolved', async () => {
    tx.bookingChange.count.mockResolvedValue(1);

    await expect(
      service.apply(
        id,
        null,
        {
          ...decision(),
          agreedRefundAmount: '0.00',
        },
        staffId,
        'AMENDMENT',
      ),
    ).rejects.toThrow('unresolved request');
    expect(tx.bookingChange.create).not.toHaveBeenCalled();
  });
  it('honors a cheaper staff amendment with no fee', async () => {
    const proposal = service.snapshot(b);
    proposal.pricing.totalAmount = '700.00';
    proposal.pricing.packageSubtotal = '700.00';
    tx.bookingChangePreview.findUnique.mockResolvedValue({
      reservationId: id,
      bookingVersion: 0,
      kind: 'AMENDMENT',
      guest: false,
      expiresAt: new Date(Date.now() + 900000),
      proposal,
    });
    const result = await service.apply(
      id,
      null,
      {
        ...decision(),
        agreedRefundAmount: '300.00',
        refundTiming: 'CHECK_IN_DAY',
      },
      staffId,
      'AMENDMENT',
    );
    expect(b.totalAmount.toFixed(2)).toBe('700.00');
    expect(result.status).toBe('APPROVED');
    expect(b.settlements[0].retainedFee.toFixed(2)).toBe('0.00');
    expect(tx.bookingSettlement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          refundTiming: 'CHECK_IN_DAY',
          refundDueAt: new Date('2030-01-01T00:00:00+08:00'),
        }) as unknown,
      }),
    );
    expect(
      tx.reservationAccommodationRequirement.deleteMany,
    ).toHaveBeenCalled();
  });
  it.each([['700.00', '200.00']])(
    'assesses the saved guest change fee for revised price %s',
    async (price, refund) => {
      const proposal = service.snapshot(b);
      proposal.pricing.totalAmount = price;
      proposal.pricing.packageSubtotal = price;
      proposal.policy.fullPaymentRequired = true;
      proposal.policy.downpaymentPercentage = undefined;
      cases = [
        change({
          kind: 'AMENDMENT',
          proposal,
          refundTiming: 'CHECK_IN_DAY',
          feeQuote: quoteBookingFee(
            'AMENDMENT',
            decimal('100'),
            decimal('1000'),
            decimal(price),
            'FULL',
            100,
          ),
        }),
      ];
      settings.get.mockResolvedValue({
        dayTourDailyCapacity: 100,
        bookingChangeFee: decimal('999'),
      });
      await service.apply(
        null,
        changeId,
        { ...decision(), agreedRefundAmount: refund },
        staffId,
      );
      expect(b.financialAdjustments[0].amount.toFixed(2)).toBe('100.00');
      expect(b.settlements[0].retainedFee.toFixed(2)).toBe('0.00');
      expect(tx.bookingSettlement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            appliedFee: decimal('100'),
            configuredFee: decimal('100'),
          }) as unknown,
        }),
      );
    },
  );
  it('approves an amendment into a payment-gated state without changing the booking', async () => {
    const proposal = service.snapshot(b);
    proposal.pricing.totalAmount = '1200.00';
    proposal.pricing.packageSubtotal = '1200.00';
    cases = [
      change({
        kind: 'AMENDMENT',
        proposal,
        feeQuote: quoteBookingFee(
          'AMENDMENT',
          decimal('100'),
          decimal('1000'),
          decimal('1200'),
        ),
      }),
    ];

    const result = await service.apply(
      null,
      changeId,
      { ...decision(), agreedRefundAmount: '0.00' },
      staffId,
    );
    expect(result.status).toBe('AWAITING_PAYMENT');
    expect(result.paymentRequiredAmount).toBe('300.00');
    expect(result.paymentFullAmount).toBe('300.00');
    expect(tx.reservation.update).not.toHaveBeenCalled();
    expect(tx.reservationUnitAssignment.createMany).not.toHaveBeenCalled();
    expect(reservations.selectUnitsForSnapshot).not.toHaveBeenCalled();
    const rejected = await service.close(
      changeId,
      {
        internalReason: 'Payment was rejected',
        guestMessage: 'The requested payment was rejected.',
      },
      staffId,
    );
    expect(rejected.status).toBe('REJECTED');
    expect(tx.reservationUnitAssignment.deleteMany).toHaveBeenCalledWith({
      where: { bookingChangeId: changeId },
    });
  });
  it('finalizes a paid amendment and removes its temporary ownership', async () => {
    const proposal = service.snapshot(b);
    proposal.pricing.totalAmount = '1200.00';
    proposal.pricing.packageSubtotal = '1200.00';
    const gated = change({
      kind: 'AMENDMENT',
      status: 'AWAITING_PAYMENT',
      proposal,
      feeQuote: quoteBookingFee(
        'AMENDMENT',
        decimal('100'),
        decimal('1000'),
        decimal('1200'),
      ),
      paymentRequiredAmount: decimal('300'),
      paymentFullAmount: decimal('300'),
      paymentDueAt: new Date(Date.now() + 3_600_000),
      approvedAt: new Date(),
      approvedByUserId: staffId,
    });
    cases = [gated];
    b.payments.push({
      amount: decimal('300'),
      voidedAt: null,
      refunds: [],
    } as (typeof b.payments)[number]);

    const result = await service.finalizePaymentGatedAmendment(
      tx as unknown as Prisma.TransactionClient,
      gated.id,
      staffId,
      randomUUID(),
      decimal('300'),
    );

    expect(result.status).toBe('APPROVED');
    expect(b.totalAmount.toFixed(2)).toBe('1200.00');
    expect(tx.reservationUnitAssignment.deleteMany).toHaveBeenCalledWith({
      where: { bookingChangeId: gated.id },
    });
  });
  it('expires overdue payment-gated changes and releases their ownership', async () => {
    const expired = change({
      kind: 'AMENDMENT',
      status: 'AWAITING_PAYMENT',
      paymentDueAt: new Date(Date.now() - 1),
    });
    cases = [expired];
    tx.bookingChange.findMany.mockResolvedValue([
      { id: expired.id, reservationId: expired.reservationId },
    ]);

    await expect(
      service.expirePaymentGatedChanges(
        tx as unknown as Prisma.TransactionClient,
      ),
    ).resolves.toBe(1);

    expect(expired.status).toBe('EXPIRED');
    expect(tx.reservationUnitAssignment.deleteMany).toHaveBeenCalledWith({
      where: { bookingChangeId: expired.id },
    });
  });
  it('does not silently delete occupants for a smaller guest count', async () => {
    const proposal = service.snapshot(b);
    proposal.stay.guestCount = 1;
    b.occupants = [{}, {}] as typeof b.occupants;
    tx.bookingChangePreview.findUnique.mockResolvedValue({
      reservationId: id,
      bookingVersion: 0,
      kind: 'AMENDMENT',
      guest: false,
      expiresAt: new Date(Date.now() + 900000),
      proposal,
    });
    await expect(
      service.apply(
        id,
        null,
        { ...decision(), agreedRefundAmount: '0.00' },
        staffId,
        'AMENDMENT',
      ),
    ).rejects.toThrow('occupants');
  });
  it('excludes the original booking when checking day-tour capacity and assignment overlaps', async () => {
    await service.allocation(
      tx as unknown as Prisma.TransactionClient,
      b,
      service.snapshot(b),
      false,
    );
    expect(tx.reservation.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: id } }) as unknown,
      }) as unknown,
    );
    expect(tx.reservationUnitAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { reservationRequirement: { reservationId: { not: id } } },
          ]) as unknown,
        }) as unknown,
      }) as unknown,
    );
    expect(
      tx.reservationAccommodationRequirement.deleteMany,
    ).not.toHaveBeenCalled();
  });
  it('keeps an awaiting-contact hold separate from booking status and inventory', async () => {
    await service.hold(
      id,
      {
        internalReason: 'Cannot contact guest',
        guestMessage: 'Please contact resort staff.',
        idempotencyKey: randomUUID(),
      },
      staffId,
    );
    expect(cases[0].status).toBe('AWAITING_CONTACT');
    expect(b.status).toBe('CONFIRMED');
    expect(tx.reservation.update).not.toHaveBeenCalled();
  });
  it('dismisses an awaiting-contact hold without changing the booking', async () => {
    const hold = change({
      kind: 'REVISION_HOLD',
      source: 'STAFF',
      status: 'AWAITING_CONTACT',
    });
    cases = [hold];

    const dismissed = await service.dismissHold(
      id,
      hold.id,
      {
        internalReason: 'Guest contact is no longer needed',
        guestMessage: 'The contact hold has been cancelled.',
      },
      staffId,
    );

    expect(dismissed.status).toBe('REJECTED');
    expect(b.status).toBe('CONFIRMED');
    expect(tx.reservation.update).not.toHaveBeenCalled();
  });
  it('withdraws a guest request idempotently without changing the booking', async () => {
    const token = 'b'.repeat(64);
    state = {
      reservationId: id,
      tokenHash: service.hash(token),
      tokenExpiresAt: new Date(Date.now() + 900000),
      email: b.contactEmail,
    };
    cases = [change()];
    expect((await service.close(changeId, null, null, token)).status).toBe(
      'WITHDRAWN',
    );
    expect((await service.close(changeId, null, null, token)).status).toBe(
      'WITHDRAWN',
    );
    expect(tx.bookingChange.update).toHaveBeenCalledTimes(1);
    expect(tx.reservation.update).not.toHaveBeenCalled();
    expect(notifications.bookingChange).toHaveBeenCalledTimes(1);
  });
  it('replays an identical approval without adding another settlement', async () => {
    cases = [change()];
    const dto = decision();
    await service.apply(null, changeId, dto, staffId);
    await service.apply(null, changeId, dto, staffId);
    expect(tx.bookingSettlement.create).toHaveBeenCalledTimes(1);
    expect(tx.bookingRevision.create).toHaveBeenCalledTimes(1);
  });
  it('supersedes an awaiting-contact hold in a direct cancellation', async () => {
    const hold = change({
      kind: 'REVISION_HOLD',
      source: 'STAFF',
      status: 'AWAITING_CONTACT',
    });
    cases = [hold];
    tx.bookingChange.findMany.mockResolvedValue([hold]);
    await service.apply(id, null, decision(), staffId, 'CANCELLATION');
    expect(hold.status).toBe('SUPERSEDED');
    expect(b.status).toBe('CANCELLED');
    expect(notifications.bookingChange).toHaveBeenCalledTimes(2);
  });
  it('rejects unavailable capacity before applying a proposal', async () => {
    const proposal = service.snapshot(b);
    settings.get.mockResolvedValue({ dayTourDailyCapacity: 1 });
    await expect(
      service.allocation(
        tx as unknown as Prisma.TransactionClient,
        b,
        proposal,
        true,
      ),
    ).rejects.toThrow('capacity');
    expect(
      tx.reservationAccommodationRequirement.deleteMany,
    ).not.toHaveBeenCalled();
  });
  it('strips internal reasons and actor identifiers from the guest contract', async () => {
    const c = change({
      internalReason: 'Private staff note',
      actorUserId: randomUUID(),
    });
    const result = GuestBookingChangeResponseDto.schema.parse(
      await service.response(
        tx as unknown as Prisma.TransactionClient,
        c,
        false,
      ),
    );
    expect(JSON.stringify(result)).not.toContain('Private staff note');
    expect(result).not.toHaveProperty('actorUserId');
  });
  it('persists OTP failures before returning a verification error and keeps them across retries', async () => {
    state = {
      reservationId: id,
      email: b.contactEmail,
      challengeId: randomUUID(),
      otpHash: '0'.repeat(64),
      otpExpiresAt: new Date(Date.now() + 600000),
      delivered: true,
      failedAttempts: 0,
    };
    for (let n = 0; n < 5; n++)
      await expect(
        service.verifyOtp({
          bookingReference: b.bookingReference,
          email: b.contactEmail!,
          otp: '123456',
        }),
      ).rejects.toThrow('invalid');
    expect(state.failedAttempts).toBe(5);
    await expect(
      service.verifyOtp({
        bookingReference: b.bookingReference,
        email: b.contactEmail!,
        otp: '123456',
      }),
    ).rejects.toThrow('invalid');
    expect(tx.bookingManagement.update).toHaveBeenCalledTimes(5);
  });
  it.each(['CONFIRMED', 'CANCELLED'] as const)(
    'consumes an OTP once for a %s booking',
    async (status) => {
      b.status = status;
      const challengeId = randomUUID();
      state = {
        reservationId: id,
        email: b.contactEmail,
        challengeId,
        otpHash: service.hash(`${challengeId}:012345`),
        otpExpiresAt: new Date(Date.now() + 600000),
        delivered: true,
        failedAttempts: 0,
      };
      const result = await service.verifyOtp({
        bookingReference: b.bookingReference,
        email: b.contactEmail!,
        otp: '012345',
      });
      expect(state.otpHash).toBeNull();
      expect(state.tokenHash).toBe(service.hash(result.managementToken));
      expect(state.tokenHash).not.toBe(result.managementToken);
      if (status === 'CANCELLED') {
        await expect(
          service.authorize(
            tx as unknown as Prisma.TransactionClient,
            result.managementToken,
            true,
          ),
        ).resolves.toMatchObject({ id, status });
      }
      await expect(
        service.verifyOtp({
          bookingReference: b.bookingReference,
          email: b.contactEmail!,
          otp: '012345',
        }),
      ).rejects.toThrow('invalid');
    },
  );
  it.each(['expiry', 'email', 'cancelled'])(
    'rejects management tokens after %s',
    async (condition) => {
      const token = 'b'.repeat(64);
      state = {
        reservationId: id,
        email: b.contactEmail,
        tokenHash: service.hash(token),
        tokenExpiresAt: new Date(Date.now() + 900000),
      };
      if (condition === 'expiry') state.tokenExpiresAt = new Date(0);
      if (condition === 'email') b.contactEmail = 'new@example.com';
      if (condition === 'cancelled') b.status = 'CANCELLED';
      await expect(
        service.authorize(tx as unknown as Prisma.TransactionClient, token),
      ).rejects.toThrow('invalid');
    },
  );
  it('returns 503 without persistence when the workflow is disabled', async () => {
    config.get.mockReturnValue(false);
    await expect(service.preview(id, { kind: 'CANCELLATION' })).rejects.toThrow(
      'disabled',
    );
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('rejects an amendment preview that does not change the booking', async () => {
    b.depositPercentage = 50;
    const proposal = service.snapshot(b);
    reservations.preparePaymentRequest.mockResolvedValue({
      snapshot: proposal,
      available: true,
      checkoutHoldMinutes: 10,
    });

    await expect(
      service.preview(id, {
        kind: 'AMENDMENT',
        details: {
          packageId,
          startDate: '2030-01-01',
          endDate: '2030-01-02',
          guestCount: 2,
          firstName: 'Guest',
          lastName: 'Person',
          email: 'guest@example.com',
          phone: '+639171234567',
          selectedExtras: [],
          specialRequests: null,
          voucherCode: null,
        },
      }),
    ).rejects.toThrow('at least one booking change');
    expect(tx.bookingChangePreview.create).not.toHaveBeenCalled();
  });
  it('uses the saved downpayment threshold for direct staff amendments', async () => {
    b.depositPercentage = 50;
    b.payments[0].amount = decimal('600');
    const proposal = service.snapshot(b);
    proposal.pricing.totalAmount = '1200.00';
    proposal.pricing.packageSubtotal = '1200.00';
    reservations.preparePaymentRequest.mockResolvedValue({
      snapshot: proposal,
      available: true,
      checkoutHoldMinutes: 10,
    });

    const result = await service.preview(id, {
      kind: 'AMENDMENT',
      details: {
        packageId,
        startDate: '2030-01-01',
        endDate: '2030-01-02',
        guestCount: 2,
        firstName: 'Guest',
        lastName: 'Person',
        email: 'guest@example.com',
        phone: '+639171234567',
        selectedExtras: [],
        specialRequests: null,
        voucherCode: null,
      },
    });

    expect(result.paymentOption).toBe('DOWNPAYMENT');
    expect(result.paymentShortfall).toBe('0.00');
  });
  it('uses the selected downpayment threshold even when the booking was fully paid', async () => {
    b.depositPercentage = 100;
    const proposal = service.snapshot(b);
    proposal.policy.downpaymentPercentage = 50;
    proposal.pricing.totalAmount = '1200.00';
    proposal.pricing.packageSubtotal = '1200.00';
    reservations.preparePaymentRequest.mockResolvedValue({
      snapshot: proposal,
      available: true,
      checkoutHoldMinutes: 10,
    });

    const result = await service.preview(id, {
      kind: 'AMENDMENT',
      paymentOption: 'DOWNPAYMENT',
      details: {
        packageId,
        startDate: '2030-01-01',
        endDate: '2030-01-02',
        guestCount: 2,
        firstName: 'Guest',
        lastName: 'Person',
        email: 'guest@example.com',
        phone: '+639171234567',
        selectedExtras: [],
        specialRequests: null,
        voucherCode: null,
      },
    });

    expect(result.paymentOption).toBe('DOWNPAYMENT');
    expect(result.depositPercentage).toBe(50);
    expect(result.paymentShortfall).toBe('0.00');
    expect(result.requiredPayment).toBe('600.00');
  });
  it.each(['FULL', 'DOWNPAYMENT'] as const)(
    'preserves the full-paid booking threshold for a %s amendment',
    async (paymentOption) => {
      b.depositPercentage = 100;
      const proposal = service.snapshot(b);
      proposal.policy.downpaymentPercentage = 50;
      proposal.pricing.totalAmount = '1200.00';
      proposal.pricing.packageSubtotal = '1200.00';
      reservations.preparePaymentRequest.mockResolvedValue({
        snapshot: proposal,
        available: true,
        checkoutHoldMinutes: 10,
      });
      settings.get.mockResolvedValue({
        dayTourDailyCapacity: 100,
        bookingChangePaymentWindowMinutes: 30,
      });

      const result = await service.preview(id, {
        kind: 'AMENDMENT',
        paymentOption,
        details: {
          packageId,
          startDate: '2030-01-01',
          endDate: '2030-01-02',
          guestCount: 2,
          firstName: 'Guest',
          lastName: 'Person',
          email: 'guest@example.com',
          phone: '+639171234567',
          selectedExtras: [],
          specialRequests: null,
          voucherCode: null,
        },
      });

      expect(result.proposal?.policy.downpaymentPercentage).toBe(
        paymentOption === 'FULL' ? undefined : 50,
      );
      expect(result.paymentShortfall).toBe(
        paymentOption === 'FULL' ? '200.00' : '0.00',
      );
      expect(result.fullPaymentAmount).toBe('200.00');
    },
  );
  it('validates required reasons and decimal refund inputs', () => {
    expect(() =>
      DirectBookingChangeDto.schema.parse({
        ...decision(),
        internalReason: ' ',
      }),
    ).toThrow();
    expect(() =>
      DirectBookingChangeDto.schema.parse({
        ...decision(),
        agreedRefundAmount: 500,
      }),
    ).toThrow();
  });
  it('activates an OTP only after provider acceptance outside the transaction', async () => {
    const originalFetch = global.fetch;
    let inside = false;
    const send = jest.fn().mockImplementation(() => {
      expect(inside).toBe(false);
      return Promise.resolve({ ok: true, body: { cancel: jest.fn() } });
    });
    global.fetch = send;
    db.$transaction.mockImplementation(
      async (fn: (t: typeof tx) => Promise<unknown>) => {
        inside = true;
        try {
          return await fn(tx);
        } finally {
          inside = false;
        }
      },
    );
    try {
      const result = await service.requestOtp({
        bookingReference: b.bookingReference,
        email: b.contactEmail!,
      });
      expect(result.message).toContain('If');
      expect(tx.bookingManagement.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            otpHash: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
          }) as unknown,
        }) as unknown,
      );
      expect(tx.bookingManagement.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { delivered: true } }) as unknown,
      );
      expect(send).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({
          headers: expect.objectContaining({
            'Idempotency-Key': expect.stringMatching(
              /^booking-management\//,
            ) as unknown,
          }) as unknown,
        }) as unknown,
      );
      const options = (send.mock.calls[0] as [string, { body: string }])[1];
      const content = JSON.parse(options.body) as {
        subject: string;
        html: string;
        text: string;
      };
      expect(content.subject).toBe('MuniMuni booking management code');
      const code = /Your code: (\d{6})/.exec(content.text)?.[1];
      expect(code).toBeDefined();
      expect(content.html).toContain(code!);
      expect(content.html).toContain('10 minutes');
      expect(content.html).not.toContain(b.bookingReference);
    } finally {
      global.fetch = originalFetch;
    }
  });
  it('invalidates a provider-rejected OTP and returns the same generic confirmation', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: false, body: { cancel: jest.fn() } });
    try {
      const result = await service.requestOtp({
        bookingReference: b.bookingReference,
        email: b.contactEmail!,
      });
      expect(result.message).toContain('If');
      expect(tx.bookingManagement.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { delivered: false, otpHash: null },
        }) as unknown,
      );
    } finally {
      global.fetch = originalFetch;
    }
  });
  it('enforces resend cooldown and hourly limits without resetting failed attempts', async () => {
    const originalFetch = global.fetch;
    const send = jest.fn();
    global.fetch = send;
    state = {
      reservationId: id,
      email: b.contactEmail,
      lastSentAt: new Date(),
      windowStartedAt: new Date(),
      sendCount: 5,
      failedAttempts: 4,
    };
    try {
      await service.requestOtp({
        bookingReference: b.bookingReference,
        email: b.contactEmail!,
      });
      expect(send).not.toHaveBeenCalled();
      expect(tx.bookingManagement.upsert).not.toHaveBeenCalled();
      expect(state.failedAttempts).toBe(4);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('fails before reading booking data when email delivery is disabled', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'BOOKING_CHANGES_ENABLED' ? true : true,
    );
    config.getOrThrow.mockImplementation((key: string) =>
      key === 'EMAIL_PROVIDER'
        ? 'disabled'
        : 'a-dedicated-booking-management-secret',
    );

    await expect(
      service.requestOtp({
        bookingReference: b.bookingReference,
        email: b.contactEmail!,
      }),
    ).rejects.toThrow('email verification is unavailable');
    expect(db.reservation.findFirst).not.toHaveBeenCalled();
  });

  it('keeps the shared staff booking gate available when email is disabled', () => {
    config.get.mockImplementation((key: string) =>
      key === 'BOOKING_CHANGES_ENABLED' ? true : true,
    );
    config.getOrThrow.mockImplementation((key: string) =>
      key === 'EMAIL_PROVIDER'
        ? 'disabled'
        : 'a-dedicated-booking-management-secret',
    );

    expect(() => service.enabled()).not.toThrow();
  });
});
