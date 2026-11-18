import { BadRequestException, ConflictException } from '@nestjs/common';
import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from '../payments/booking-payment-requests.examples';
import type { BookingPaymentSnapshot } from './booking-payment-snapshot';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GuestProfilesService } from '../guests/guest-profiles.service';
import { ReservationsService } from './reservations.service';
import { SettingsService } from '../settings/settings.service';
import { VouchersService } from '../vouchers/vouchers.service';

describe('ReservationsService availability', () => {
  const database = {
    accommodationUnit: { findMany: jest.fn() },
    reservationUnitOccupancy: { findMany: jest.fn().mockResolvedValue([]) },
    package: { findFirst: jest.fn(), findMany: jest.fn() },
    bookingExtra: { findMany: jest.fn() },
    packagePriceRule: { findMany: jest.fn() },
    bookingRevision: { create: jest.fn() },
    reservation: {
      aggregate: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
    },
    reservationAccommodationRequirement: { groupBy: jest.fn() },
    bookingPaymentRequest: {
      aggregate: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    reservationUnitAssignment: {
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    checkoutHold: {
      findMany: jest.fn(),
      aggregate: jest.fn(),
      updateMany: jest.fn(),
    },
    bookingDateBlock: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const guestProfiles = { findOrCreateForBooking: jest.fn() };
  const settings = {
    get: jest.fn().mockResolvedValue({
      dayTourDailyCapacity: 100,
      overnightCheckInTime: '14:00',
      overnightCheckOutTime: '12:00',
      dayTourCheckInTime: '08:00',
      dayTourCheckOutTime: '17:00',
      reservationDepositPercentage: 50,
    }),
  };
  const vouchers = {
    resolveForPricing: jest.fn(),
    pricingSnapshot: jest.fn(),
  };
  const voucherRedemptions = {
    assertAvailable: jest.fn(),
    reserve: jest.fn(),
    consume: jest.fn(),
    releaseForCheckoutHolds: jest.fn(),
  };
  const service = new ReservationsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    guestProfiles as unknown as GuestProfilesService,
    settings as unknown as SettingsService,
    vouchers as unknown as VouchersService,
    voucherRedemptions as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.reservationUnitOccupancy.findMany.mockResolvedValue([]);
    database.bookingExtra.findMany.mockResolvedValue([]);
    database.packagePriceRule.findMany.mockResolvedValue([]);
    database.bookingPaymentRequest.aggregate.mockResolvedValue({
      _sum: { guestCount: 0 },
    });
    database.bookingPaymentRequest.findMany.mockResolvedValue([]);
    database.bookingPaymentRequest.findUnique.mockResolvedValue(null);
    database.reservationUnitAssignment.findMany.mockResolvedValue([]);
    database.accommodationUnit.findMany.mockResolvedValue([]);
    database.checkoutHold.findMany.mockResolvedValue([]);
    database.checkoutHold.updateMany.mockResolvedValue({ count: 0 });
    database.checkoutHold.aggregate.mockResolvedValue({
      _sum: { guestCount: 0 },
    });
    database.bookingDateBlock.findFirst.mockResolvedValue(null);
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    guestProfiles.findOrCreateForBooking.mockResolvedValue({
      id: '8fec9ab6-14e6-4b1a-8192-bd797693369e',
    });
  });

  const actor = {
    sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    type: 'access' as const,
    role: 'ADMIN',
    permissions: ['payments:review'],
    mustChangePassword: false,
  };
  const requestId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
  const typeId = 'ce56cc18-9272-490c-900a-c459db55fef5';
  const requirementId = '8fec9ab6-14e6-4b1a-8192-bd797693369e';
  const paidSnapshot: BookingPaymentSnapshot = {
    version: 1,
    ...BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
    policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
  };
  const roomSnapshot: BookingPaymentSnapshot = {
    ...paidSnapshot,
    package: {
      ...paidSnapshot.package,
      name: 'Saved Room Package',
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: '1200.00',
      additionalGuestPrice: '300.00',
      entrancePricePerGuest: null,
      includedGuests: 2,
      inclusions: [{ text: 'Saved inclusion', position: 0 }],
      accommodationRequirements: [
        {
          accommodationTypeId: typeId,
          accommodationTypeName: 'Saved Room',
          maxGuestsPerUnit: 2,
          quantity: 1,
        },
      ],
    },
    stay: { ...paidSnapshot.stay, numberOfNights: 1 },
    pricing: {
      chargedEntranceGuestCount: 0,
      chargedAdditionalGuestCount: 0,
      packageSubtotal: '1200.00',
      entranceSubtotal: '0.00',
      additionalGuestSubtotal: '0.00',
      extrasSubtotal: '0.00',
      totalAmount: '1200.00',
    },
  };

  it('locks candidate units in one ordered database call before assigning them', async () => {
    const units = [
      {
        id: 'b3bbf8cb-7188-4eab-a036-b70842748c34',
        accommodationTypeId: typeId,
      },
      {
        id: '0c068b60-8ff4-454a-a01b-5e346d6828bc',
        accommodationTypeId: typeId,
      },
    ];
    database.accommodationUnit.findMany.mockResolvedValue(units);

    const selected = await service.selectUnitsForSnapshot(
      database as unknown as Prisma.TransactionClient,
      roomSnapshot,
    );

    expect(selected).toEqual([units[0].id]);
    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    const calls = database.$queryRaw.mock.calls as unknown as Array<
      [Prisma.Sql]
    >;
    const query = calls[0][0];
    expect(query.sql).toContain('ORDER BY unit_id');
    expect(query.values).toEqual([units[1].id, units[0].id]);
  });

  it('keeps day-tour guest capacity while deferring accommodation checks for a checkout hold', async () => {
    database.package.findFirst.mockResolvedValue({
      id: roomSnapshot.package.id,
      name: 'Day tour with a room',
      slug: 'day-tour-room',
      status: 'ACTIVE',
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
      basePrice: new Prisma.Decimal('600.00'),
      includedGuests: null,
      maxGuests: null,
      requirements: [
        {
          quantity: 1,
          accommodationType: {
            id: typeId,
            name: 'Room',
            maxGuests: 2,
            _count: { units: 2 },
          },
        },
      ],
      inclusions: [],
    });
    database.reservation.aggregate.mockResolvedValue({
      _sum: { guestCount: 0 },
    });
    settings.get.mockResolvedValueOnce({
      dayTourDailyCapacity: 1,
      checkoutHoldMinutes: 10,
      reservationDownpaymentPercentage: 50,
      dayTourCheckInTime: '08:00',
      dayTourCheckOutTime: '17:00',
    });

    const result = await service.preparePaymentRequest(
      database as unknown as Prisma.TransactionClient,
      {
        packageId: roomSnapshot.package.id,
        startDate: '2026-10-01',
        guestCount: 2,
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
        selectedExtras: [],
      },
      undefined,
      { deferAccommodationAvailability: true },
    );

    expect(result.available).toBe(false);
    expect(result.checkoutHoldMinutes).toBe(10);
    expect(result.snapshot.package.accommodationRequirements).toHaveLength(1);
    expect(
      database.reservationAccommodationRequirement.groupBy,
    ).not.toHaveBeenCalled();
    expect(database.reservationUnitAssignment.findMany).not.toHaveBeenCalled();
    expect(database.reservationUnitOccupancy.findMany).not.toHaveBeenCalled();
  });

  it('keeps overnight guest limits while deferring accommodation checks', async () => {
    database.package.findFirst.mockResolvedValue({
      id: roomSnapshot.package.id,
      name: 'Overnight room',
      slug: 'overnight-room',
      status: 'ACTIVE',
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal('1200.00'),
      additionalGuestPrice: new Prisma.Decimal('300.00'),
      includedGuests: 0,
      maxGuests: 1,
      requirements: [
        {
          quantity: 1,
          accommodationType: {
            id: typeId,
            name: 'Room',
            maxGuests: 2,
            _count: { units: 2 },
          },
        },
      ],
      inclusions: [],
    });

    const result = await service.preparePaymentRequest(
      database as unknown as Prisma.TransactionClient,
      {
        packageId: roomSnapshot.package.id,
        startDate: '2026-10-01',
        endDate: '2026-10-02',
        guestCount: 2,
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
        selectedExtras: [],
      },
      undefined,
      { deferAccommodationAvailability: true },
    );

    expect(result.available).toBe(false);
    expect(
      database.reservationAccommodationRequirement.groupBy,
    ).not.toHaveBeenCalled();
  });

  it('rejects a concrete unit already blocked by another booking', async () => {
    const unitId = '0c068b60-8ff4-454a-a01b-5e346d6828bc';
    database.accommodationUnit.findMany.mockResolvedValue([
      { id: unitId, accommodationTypeId: typeId },
    ]);
    database.reservationUnitAssignment.findMany.mockResolvedValue([
      { accommodationUnitId: unitId },
    ]);

    const selected = await service.selectUnitsForSnapshot(
      database as unknown as Prisma.TransactionClient,
      roomSnapshot,
    );

    expect(selected).toBeNull();
    const calls = database.reservationUnitAssignment.findMany.mock
      .calls as unknown as Array<
      [Prisma.ReservationUnitAssignmentFindManyArgs]
    >;
    expect(calls[0][0].where).toMatchObject({ blocksAvailability: true });
  });
  const hold = {
    id: '7df3616b-17ce-453b-8754-405011f62f5e',
    accommodationUnitId: 'f20da8e0-24b0-4379-a13f-fdb3ac7fe607',
    startDate: new Date('2026-10-01T00:00:00.000Z'),
    endDate: new Date('2026-10-02T00:00:00.000Z'),
    blocksAvailability: true,
    accommodationUnit: { accommodationTypeId: typeId, status: 'ACTIVE' },
  };

  it('saves a no-email walk-in with full-payment policy and no automatic check-in', async () => {
    database.reservation.create.mockResolvedValue({ id: 'reservation-id' });
    await service.createSnapshotReservation(
      database as unknown as Prisma.TransactionClient,
      { ...paidSnapshot, contact: { ...paidSnapshot.contact, email: null } },
      'WALK_IN',
      {},
    );
    const input = database.reservation.create.mock.calls[0] as [
      {
        data: {
          bookingType: string;
          contactEmail: string | null;
          status: string;
          depositPercentage: number;
          checkedInAt?: unknown;
        };
      },
    ];
    expect(input[0].data).toMatchObject({
      bookingType: 'WALK_IN',
      contactEmail: null,
      status: 'CONFIRMED',
      depositPercentage: 100,
    });
    expect(input[0].data.checkedInAt).toBeUndefined();
  });

  it('creates a fully paid day-tour booking without deadline metadata', async () => {
    database.reservation.create.mockResolvedValue({
      id: 'reservation-id',
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      accommodationRequirements: [],
    });
    await service.createFromReviewedPayment(
      database as unknown as Prisma.TransactionClient,
      requestId,
      paidSnapshot,
      actor,
      {},
    );
    expect(database.reservation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'CONFIRMED',
          depositPercentage: 100,
          requiredDepositAmount: '1200.00',
          totalAmount: '1200.00',
          checkInTime: '08:00',
          checkOutTime: '17:00',
        }) as unknown,
      }),
    );
    expect(database.reservationUnitAssignment.update).not.toHaveBeenCalled();
  });

  it('copies held version 4 price evidence into the reservation without resolving it again', async () => {
    const breakdown = [
      {
        date: paidSnapshot.stay.startDate,
        sourcePackageId: paidSnapshot.package.id,
        sourcePackageName: paidSnapshot.package.name,
        ruleId: null,
        ruleKind: 'BASE' as const,
        rateName: 'Regular price',
        unit: 'PER_GUEST' as const,
        unitPrice: '600.00',
        quantity: 2,
        subtotal: '1200.00',
      },
    ];
    database.reservation.create.mockResolvedValue({
      id: 'reservation-id',
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      accommodationRequirements: [],
    });
    await service.createFromReviewedPayment(
      database as unknown as Prisma.TransactionClient,
      requestId,
      {
        ...paidSnapshot,
        version: 4,
        schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
        pricing: { ...paidSnapshot.pricing, breakdown },
      },
      actor,
      {},
    );
    expect(database.reservation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          pricingBreakdown: breakdown,
          totalAmount: '1200.00',
        }) as unknown,
      }),
    );
    expect(database.packagePriceRule.findMany).not.toHaveBeenCalled();
  });

  it('materializes immutable extra snapshots during payment approval', async () => {
    database.reservation.create.mockResolvedValue({
      id: 'reservation-id',
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      accommodationRequirements: [],
    });
    await service.createFromReviewedPayment(
      database as unknown as Prisma.TransactionClient,
      requestId,
      {
        ...paidSnapshot,
        version: 3,
        schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
        extras: [
          {
            id: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
            name: 'Corkage',
            pricingMode: 'PER_QUANTITY',
            unitPrice: '500.00',
            quantity: 2,
            subtotal: '1000.00',
            effect: 'NONE',
            earlyCheckInTime: null,
          },
        ],
        pricing: {
          ...paidSnapshot.pricing,
          extrasSubtotal: '1000.00',
          totalAmount: '2200.00',
        },
      },
      actor,
      {},
    );

    // Jest's untyped mock-call tuple is narrowed immediately to the asserted shape.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    const createInput = database.reservation.create.mock.calls[0]?.[0] as
      | {
          data: {
            extrasSubtotal: string;
            totalAmount: string;
            extras: unknown;
          };
        }
      | undefined;
    expect(createInput?.data).toMatchObject({
      extrasSubtotal: '1000.00',
      totalAmount: '2200.00',
      extras: {
        create: [
          expect.objectContaining({
            name: 'Corkage',
            subtotal: '1000.00',
            position: 0,
          }),
        ],
      },
    });
  });

  it('transfers review-held rooms in place and preserves saved prices and inclusions', async () => {
    database.reservationUnitAssignment.findMany.mockResolvedValue([hold]);
    database.reservation.create.mockResolvedValue({
      id: 'reservation-id',
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      accommodationRequirements: [
        { id: requirementId, accommodationTypeId: typeId },
      ],
    });
    await service.createFromReviewedPayment(
      database as unknown as Prisma.TransactionClient,
      requestId,
      roomSnapshot,
      actor,
      {},
    );
    expect(database.reservation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          packageName: 'Saved Room Package',
          packageBasePrice: '1200.00',
          totalAmount: '1200.00',
          inclusions: { create: roomSnapshot.package.inclusions },
          accommodationRequirements: {
            create: roomSnapshot.package.accommodationRequirements,
          },
        }) as unknown,
      }),
    );
    expect(database.reservationUnitAssignment.update).toHaveBeenCalledWith({
      where: { id: hold.id },
      data: {
        bookingPaymentRequestId: null,
        reservationRequirementId: requirementId,
      },
    });
    expect(
      database.reservationUnitAssignment.updateMany,
    ).not.toHaveBeenCalled();
    expect(database.package.findFirst).not.toHaveBeenCalled();
    expect(settings.get).not.toHaveBeenCalled();
    expect(guestProfiles.findOrCreateForBooking).toHaveBeenCalledWith(
      database,
      roomSnapshot.contact,
      {},
    );
    expect(database.$queryRaw).toHaveBeenCalledTimes(3);
  });

  it.each([
    'missing',
    'inactive',
    'wrong dates',
    'wrong type',
    'unblocked',
    'extra',
  ])('rejects %s holds before guest/booking creation', async (condition) => {
    const changed = { ...hold };
    if (condition === 'inactive')
      changed.accommodationUnit = {
        ...hold.accommodationUnit,
        status: 'MAINTENANCE',
      };
    if (condition === 'wrong dates')
      changed.endDate = new Date('2026-10-03T00:00:00.000Z');
    if (condition === 'wrong type')
      changed.accommodationUnit = {
        ...hold.accommodationUnit,
        accommodationTypeId: 'another-type',
      };
    if (condition === 'unblocked') changed.blocksAvailability = false;
    database.reservationUnitAssignment.findMany.mockResolvedValue(
      condition === 'missing'
        ? []
        : condition === 'extra'
          ? [hold, changed]
          : [changed],
    );
    await expect(
      service.createFromReviewedPayment(
        database as unknown as Prisma.TransactionClient,
        requestId,
        roomSnapshot,
        actor,
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.reservation.create).not.toHaveBeenCalled();
    expect(guestProfiles.findOrCreateForBooking).not.toHaveBeenCalled();
    expect(database.reservationUnitAssignment.update).not.toHaveBeenCalled();
  });

  it('releases only the rejected request’s blocking rows while retaining assignment history', async () => {
    database.reservationUnitAssignment.findMany.mockResolvedValue([hold]);
    await service.releasePaymentRequestHolds(
      database as unknown as Prisma.TransactionClient,
      requestId,
      roomSnapshot,
    );
    expect(database.reservationUnitAssignment.updateMany).toHaveBeenCalledWith({
      where: { bookingPaymentRequestId: requestId, blocksAvailability: true },
      data: { blocksAvailability: false },
    });
    expect(database.reservation.create).not.toHaveBeenCalled();
  });

  it('converts custom saved version 2 times without reading changed settings', async () => {
    database.reservation.create.mockResolvedValue({
      id: 'reservation-id',
      bookingReference: 'MUNI-A1B2C3D4E5F60708',
      accommodationRequirements: [],
    });
    await service.createFromReviewedPayment(
      database as unknown as Prisma.TransactionClient,
      requestId,
      {
        ...paidSnapshot,
        version: 2,
        schedule: { checkInTime: '09:00', checkOutTime: '18:00' },
      },
      actor,
      {},
    );
    expect(database.reservation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          checkInTime: '09:00',
          checkOutTime: '18:00',
        }) as unknown,
      }),
    );
    expect(settings.get).not.toHaveBeenCalled();
  });
  it('counts every blocking day-tour guest against the shared limit', async () => {
    database.package.findFirst.mockResolvedValue({
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      slug: 'basic-day-tour',
      type: 'DAY_TOUR',
      maxGuests: null,
      requirements: [],
    });
    database.reservation.aggregate.mockResolvedValue({
      _sum: { guestCount: 96 },
    });

    await expect(
      service.checkPackageAvailability('basic-day-tour', {
        startDate: '2026-09-05',
        guestCount: 5,
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        available: false,
        unavailableReasons: ['DAY_TOUR_CAPACITY_EXCEEDED'],
        dayTourCapacity: { limit: 100, reserved: 96, remaining: 4 },
      }),
    );
    expect(database.reservation.aggregate).toHaveBeenCalledWith({
      where: {
        packageType: 'DAY_TOUR',
        startDate: new Date('2026-09-05T00:00:00.000Z'),
        status: { in: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] },
      },
      _sum: { guestCount: true },
    });
  });

  it('reports an active booking date block as an availability reason', async () => {
    database.package.findFirst.mockResolvedValue({
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      slug: 'basic-day-tour',
      type: 'DAY_TOUR',
      maxGuests: null,
      requirements: [],
    });
    database.bookingDateBlock.findFirst.mockResolvedValue({
      startDate: new Date('2026-09-05T00:00:00.000Z'),
      endDate: new Date('2026-09-07T00:00:00.000Z'),
    });

    await expect(
      service.checkPackageAvailability('basic-day-tour', {
        startDate: '2026-09-05',
        guestCount: 1,
      }),
    ).resolves.toMatchObject({
      available: false,
      unavailableReasons: ['BOOKING_DATE_BLOCKED'],
      bookingDateBlock: { startDate: '2026-09-05', endDate: '2026-09-07' },
    });
  });

  it('counts pending proof-review guests across all day-tour packages', async () => {
    database.package.findFirst.mockResolvedValue({
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      slug: 'basic-day-tour',
      type: 'DAY_TOUR',
      maxGuests: null,
      requirements: [],
    });
    database.reservation.aggregate.mockResolvedValue({
      _sum: { guestCount: 90 },
    });
    database.bookingPaymentRequest.findMany.mockResolvedValue([
      { checkoutHold: { guestCount: 8 } },
    ]);
    const result = await service.checkPackageAvailability('basic-day-tour', {
      startDate: '2026-10-01',
      guestCount: 3,
    });
    expect(result).toMatchObject({
      available: false,
      dayTourCapacity: { reserved: 98, remaining: 2 },
    });
    expect(database.bookingPaymentRequest.findMany).toHaveBeenCalledWith({
      where: {
        status: 'PENDING_REVIEW',
        checkoutHold: {
          packageType: 'DAY_TOUR',
          startDate: new Date('2026-10-01T00:00:00.000Z'),
        },
      },
      select: { checkoutHold: { select: { guestCount: true } } },
    });
  });

  it('counts review-held rooms alongside reservation requirements', async () => {
    const typeId = 'ce56cc18-9272-490c-900a-c459db55fef5';
    database.package.findFirst.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      slug: 'family-overnight',
      type: 'OVERNIGHT',
      maxGuests: 2,
      requirements: [
        {
          quantity: 1,
          accommodationType: { id: typeId, name: 'Room', _count: { units: 2 } },
        },
      ],
    });
    database.reservationAccommodationRequirement.groupBy.mockResolvedValue([
      { accommodationTypeId: typeId, _sum: { quantity: 1 } },
    ]);
    database.reservationUnitAssignment.findMany.mockResolvedValue([
      { accommodationUnit: { accommodationTypeId: typeId } },
    ]);
    const result = await service.checkPackageAvailability('family-overnight', {
      startDate: '2026-10-01',
      endDate: '2026-10-02',
      guestCount: 2,
    });
    expect(result).toMatchObject({
      available: false,
      accommodationCapacity: [{ reservedUnits: 2, availableUnits: 0 }],
    });
  });

  it('resolves a fixed day tour and extra guests from their respective packages', async () => {
    const fixedId = 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38';
    const basicId = '1dd95db8-50b9-439d-b42a-78d29ba7412b';
    database.package.findFirst.mockResolvedValue({
      id: fixedId,
      name: 'Cottage',
      status: 'ACTIVE',
      slug: 'cottage',
      type: 'DAY_TOUR',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal('1000'),
      includedGuests: 2,
      maxGuests: null,
      requirements: [],
      inclusions: [],
    });
    database.package.findMany.mockResolvedValue([
      {
        id: basicId,
        name: 'Basic Day Tour',
        basePrice: new Prisma.Decimal('250'),
      },
    ]);
    database.reservation.aggregate.mockResolvedValue({
      _sum: { guestCount: 0 },
    });
    database.packagePriceRule.findMany.mockResolvedValue([
      {
        id: '88356b8d-e585-4009-9339-f05d5fe90001',
        packageId: basicId,
        unit: 'PER_GUEST',
        kind: 'WEEKDAY',
        dayOfWeek: 4,
        startDate: null,
        endDate: null,
        amount: new Prisma.Decimal('300'),
        name: 'Thursday',
      },
    ]);
    const result = await service.preparePaymentRequest(
      database as unknown as Prisma.TransactionClient,
      {
        packageId: fixedId,
        startDate: '2026-10-01',
        guestCount: 4,
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
      },
    );
    expect(result.snapshot.pricing).toMatchObject({
      packageSubtotal: '1000.00',
      entranceSubtotal: '600.00',
      totalAmount: '1600.00',
      breakdown: [
        expect.objectContaining({
          sourcePackageId: fixedId,
          unit: 'PER_PACKAGE',
          subtotal: '1000.00',
        }),
        expect.objectContaining({
          sourcePackageId: basicId,
          unit: 'PER_GUEST',
          quantity: 2,
          subtotal: '600.00',
        }),
      ],
    });
    expect(database.packagePriceRule.findMany).toHaveBeenCalledTimes(1);
  });

  it.each(['ACTIVE', 'INACTIVE'])(
    'prepares snapshots without booking writes for %s packages',
    async (status) => {
      database.package.findFirst.mockResolvedValue({
        id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
        name: 'Basic Day Tour',
        status,
        slug: 'basic-day-tour',
        type: 'DAY_TOUR',
        pricingMode: 'PER_PERSON',
        basePrice: new Prisma.Decimal('600.00'),
        includedGuests: null,
        maxGuests: null,
        requirements: [],
        inclusions: [],
      });
      database.reservation.aggregate.mockResolvedValue({
        _sum: { guestCount: 0 },
      });
      const result = await service.preparePaymentRequest(
        database as unknown as Prisma.TransactionClient,
        {
          packageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
          startDate: '2026-10-01',
          guestCount: 2,
          firstName: 'Maria',
          lastName: 'Santos',
          email: 'maria@example.com',
          phone: '+639171234567',
        },
      );
      expect(result).toMatchObject({
        available: status === 'ACTIVE',
        snapshot: {
          version: 6,
          schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
          pricing: { totalAmount: '1200.00' },
          policy: { fullPaymentRequired: true },
          stay: { endDate: '2026-10-02', numberOfNights: 0 },
        },
      });
      expect(database.$queryRaw).toHaveBeenCalled();
      expect(database.reservation.create).not.toHaveBeenCalled();
      expect(guestProfiles.findOrCreateForBooking).not.toHaveBeenCalled();
    },
  );

  it('applies an applicable voucher after resolving package prices', async () => {
    database.package.findFirst.mockResolvedValue({
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      name: 'Basic Day Tour',
      status: 'ACTIVE',
      slug: 'basic-day-tour',
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
      basePrice: new Prisma.Decimal('600.00'),
      includedGuests: null,
      maxGuests: null,
      requirements: [],
      inclusions: [],
    });
    database.reservation.aggregate.mockResolvedValue({
      _sum: { guestCount: 0 },
    });
    const voucher = {
      id: '4da3afc6-497f-4a84-97ee-76f9769e1cb7',
      code: 'STAY10',
      name: 'Ten percent',
      discountType: 'PERCENTAGE',
      value: new Prisma.Decimal('10.00'),
      applicationBasis: 'SUBTOTAL',
      chargeScope: 'PACKAGE_ONLY',
      packageType: 'DAY_TOUR',
      startsAt: null,
      endsAt: null,
      targets: [],
    };
    vouchers.resolveForPricing.mockResolvedValue(voucher);
    vouchers.pricingSnapshot.mockReturnValue({
      id: voucher.id,
      code: voucher.code,
      name: voucher.name,
      discountType: voucher.discountType,
      value: '10.00',
      applicationBasis: voucher.applicationBasis,
      chargeScope: voucher.chargeScope,
      packageType: voucher.packageType,
      packageIds: [],
      startsAt: null,
      endsAt: null,
    });
    const result = await service.preparePaymentRequest(
      database as unknown as Prisma.TransactionClient,
      {
        packageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
        startDate: '2026-10-01',
        guestCount: 2,
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
        selectedExtras: [],
        voucherCode: 'stay10',
      },
    );
    expect(result.snapshot.pricing).toMatchObject({
      entranceSubtotal: '1200.00',
      discountAmount: '120.00',
      totalAmount: '1080.00',
      voucher: { code: 'STAY10' },
    });
  });

  it('checks overnight guest and accommodation capacity', async () => {
    database.package.findFirst.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      slug: 'family-overnight',
      type: 'OVERNIGHT',
      maxGuests: 8,
      requirements: [
        {
          quantity: 2,
          accommodationType: {
            id: 'ce56cc18-9272-490c-900a-c459db55fef5',
            name: 'Deluxe Room',
            _count: { units: 3 },
          },
        },
      ],
    });
    database.reservationAccommodationRequirement.groupBy.mockResolvedValue([
      {
        accommodationTypeId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        _sum: { quantity: 2 },
      },
    ]);

    const result = await service.checkPackageAvailability('family-overnight', {
      startDate: '2026-09-05',
      endDate: '2026-09-07',
      guestCount: 8,
    });

    expect(result.available).toBe(false);
    expect(result.unavailableReasons).toEqual(['ACCOMMODATION_UNAVAILABLE']);
    expect(result.accommodationCapacity[0]).toEqual(
      expect.objectContaining({
        requiredUnits: 2,
        activeUnits: 3,
        reservedUnits: 2,
        availableUnits: 1,
      }),
    );
    expect(
      database.reservationAccommodationRequirement.groupBy,
    ).toHaveBeenCalledWith({
      by: ['accommodationTypeId'],
      where: {
        accommodationTypeId: {
          in: ['ce56cc18-9272-490c-900a-c459db55fef5'],
        },
        reservation: {
          status: { in: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] },
          startDate: { lt: new Date('2026-09-07T00:00:00.000Z') },
          endDate: { gt: new Date('2026-09-05T00:00:00.000Z') },
        },
        unitAssignments: { some: { blocksAvailability: true } },
      },
      _sum: { quantity: true },
    });
  });

  it('checks both shared capacity and cottages for a day tour', async () => {
    database.package.findFirst.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      slug: 'family-cottage-day-tour',
      type: 'DAY_TOUR',
      maxGuests: null,
      requirements: [
        {
          quantity: 1,
          accommodationType: {
            id: 'ce56cc18-9272-490c-900a-c459db55fef5',
            name: 'Day Cottage',
            _count: { units: 2 },
          },
        },
      ],
    });
    database.reservation.aggregate.mockResolvedValue({
      _sum: { guestCount: 40 },
    });
    database.reservationAccommodationRequirement.groupBy.mockResolvedValue([
      {
        accommodationTypeId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        _sum: { quantity: 2 },
      },
    ]);

    const result = await service.checkPackageAvailability(
      'family-cottage-day-tour',
      { startDate: '2026-09-05', guestCount: 10 },
    );

    expect(result.dayTourCapacity).toEqual({
      limit: 100,
      reserved: 40,
      remaining: 60,
    });
    expect(result.available).toBe(false);
    expect(result.unavailableReasons).toEqual(['ACCOMMODATION_UNAVAILABLE']);
  });

  it('requires an end date for an overnight package', async () => {
    database.package.findFirst.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      slug: 'family-overnight',
      type: 'OVERNIGHT',
      maxGuests: 8,
      requirements: [],
    });

    await expect(
      service.checkPackageAvailability('family-overnight', {
        startDate: '2026-09-05',
        guestCount: 2,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('quotes an overnight package per night', async () => {
    database.package.findFirst.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      name: 'Family Overnight',
      slug: 'family-overnight',
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal('12500.00'),
      additionalGuestPrice: new Prisma.Decimal('750.00'),
      includedGuests: 4,
      maxGuests: 8,
      inclusions: [],
      requirements: [],
    });

    const result = await service.quotePublic({
      packageId: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      startDate: '2026-09-10',
      endDate: '2026-09-13',
      guestCount: 8,
    });

    expect(result.stay.numberOfNights).toBe(3);
    expect(result.pricing).toMatchObject({
      basePricePerNight: '12500.00',
      chargedEntranceGuestCount: 0,
      chargedAdditionalGuestCount: 4,
      packageSubtotal: '46500.00',
      entranceSubtotal: '0.00',
      additionalGuestSubtotal: '9000.00',
      extrasSubtotal: '0.00',
      totalAmount: '46500.00',
    });
    expect(result.payment).toEqual({
      fullPaymentRequired: false,
      downpaymentPercentage: 50,
      fullAmount: '46500.00',
      requiredAmount: '23250.00',
    });
    expect(result).not.toHaveProperty('deposit');
  });

  it('authoritatively prices extras and applies an early check-in schedule', async () => {
    const extraId = 'b9271c63-36dc-4c1e-adc6-27d58b019ba8';
    database.package.findFirst.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      name: 'Family Overnight',
      slug: 'family-overnight',
      status: 'ACTIVE',
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal('12500.00'),
      additionalGuestPrice: new Prisma.Decimal('750.00'),
      includedGuests: 2,
      maxGuests: 8,
      inclusions: [],
      requirements: [],
    });
    database.bookingExtra.findMany.mockResolvedValue([
      {
        id: extraId,
        name: 'Early Check-in',
        status: 'ACTIVE',
        applicablePackageTypes: [{ packageType: 'OVERNIGHT' }],
        pricingMode: 'FLAT',
        price: new Prisma.Decimal('500.00'),
        maxQuantity: null,
        effect: 'EARLY_CHECK_IN',
        earlyCheckInTime: '10:00',
      },
    ]);

    const result = await service.quotePublic({
      packageId: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      startDate: '2026-09-10',
      endDate: '2026-09-11',
      guestCount: 2,
      selectedExtras: [{ extraId }],
    });

    expect(result.extras).toEqual([
      expect.objectContaining({ id: extraId, subtotal: '500.00' }),
    ]);
    expect(result.pricing).toMatchObject({
      extrasSubtotal: '500.00',
      totalAmount: '13000.00',
    });
    expect(result.schedule.checkInTime).toBe('10:00');
  });

  it('looks up a reservation using only the booking reference', async () => {
    database.reservation.findFirst.mockResolvedValue(null);

    await expect(
      service.lookupPublic({
        bookingReference: 'MUNI-ABCD1234EF567890',
      }),
    ).rejects.toThrow('Reservation not found');
    expect(database.reservation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          bookingReference: 'MUNI-ABCD1234EF567890',
        },
      }),
    );
  });
  it.each([false, true])(
    'counts overdue occupation beyond saved ranges without double counting overlap=%s',
    async (overlap) => {
      database.package.findFirst.mockResolvedValue({
        id: 'package-id',
        slug: 'room',
        type: 'OVERNIGHT',
        maxGuests: 2,
        requirements: [
          {
            quantity: 1,
            accommodationType: {
              id: typeId,
              name: 'Room',
              _count: { units: 2 },
            },
          },
        ],
      });
      database.reservationAccommodationRequirement.groupBy.mockResolvedValue([
        { accommodationTypeId: typeId, _sum: { quantity: 1 } },
      ]);
      database.reservationUnitOccupancy.findMany.mockResolvedValue([
        {
          accommodationUnitId: 'occupied-unit',
          accommodationUnit: { accommodationTypeId: typeId, status: 'ACTIVE' },
          reservation: {
            packageType: 'OVERNIGHT',
            startDate: new Date('2026-09-04T00:00:00Z'),
            endDate: new Date('2026-09-06T00:00:00Z'),
            checkInTime: '14:00',
            checkOutTime: '12:00',
          },
        },
      ]);
      const response = await service.checkPackageAvailability('room', {
        startDate: overlap ? '2026-09-05' : '2026-10-01',
        endDate: overlap ? '2026-09-06' : '2026-10-02',
        guestCount: 2,
      });
      expect(response.accommodationCapacity[0].reservedUnits).toBe(
        overlap ? 1 : 2,
      );
      expect(response.available).toBe(overlap);
    },
  );
  it('uses current rates for newly added dates while keeping saved extra rates', async () => {
    const extraId = '18cad0fb-c0f6-4198-9715-0809d5d5de46';
    database.package.findFirst.mockResolvedValue({
      id: roomSnapshot.package.id,
      name: 'Changed catalog name',
      slug: 'room',
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal(2500),
      additionalGuestPrice: new Prisma.Decimal('300.00'),
      includedGuests: 2,
      maxGuests: 8,
      status: 'ACTIVE',
      inclusions: [],
      requirements: [],
    });
    database.bookingExtra.findMany.mockResolvedValue([
      {
        id: extraId,
        name: 'New label',
        status: 'INACTIVE',
        applicablePackageTypes: [{ packageType: 'OVERNIGHT' }],
        pricingMode: 'PER_NIGHT',
        price: new Prisma.Decimal(200),
        effect: 'NONE',
        earlyCheckInTime: null,
        maxQuantity: null,
      },
    ]);
    const saved = {
      ...roomSnapshot,
      version: 3 as const,
      schedule: { checkInTime: '14:00', checkOutTime: '12:00' },
      extras: [
        {
          id: extraId,
          name: 'Saved extra',
          pricingMode: 'PER_NIGHT' as const,
          unitPrice: '30.00',
          quantity: 1,
          subtotal: '30.00',
          effect: 'NONE' as const,
          earlyCheckInTime: null,
        },
      ],
    };
    const result = await service.preparePaymentRequest(
      database as unknown as Prisma.TransactionClient,
      {
        packageId: roomSnapshot.package.id,
        startDate: '2030-01-01',
        endDate: '2030-01-03',
        guestCount: 2,
        firstName: 'Guest',
        lastName: 'Person',
        email: 'guest@example.com',
        phone: '+639171234567',
        selectedExtras: [{ extraId }],
      },
      saved,
    );
    expect(result.snapshot.pricing.packageSubtotal).toBe('5000.00');
    expect(result.snapshot.pricing.extrasSubtotal).toBe('60.00');
    expect(result.snapshot.extras[0].name).toBe('Saved extra');
    expect(result.snapshot.package.name).toBe('Saved Room Package');
  });
  it('keeps a saved nightly rate and resolves only the newly added date', async () => {
    database.package.findFirst.mockResolvedValue({
      id: roomSnapshot.package.id,
      name: 'Current room',
      slug: 'room',
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal('2500.00'),
      additionalGuestPrice: new Prisma.Decimal('300.00'),
      includedGuests: 2,
      maxGuests: 8,
      status: 'ACTIVE',
      inclusions: [],
      requirements: [],
    });
    const oldEntry = {
      date: '2030-01-01',
      sourcePackageId: roomSnapshot.package.id,
      sourcePackageName: 'Saved Room Package',
      ruleId: null,
      ruleKind: 'BASE' as const,
      rateName: 'Regular price',
      unit: 'PER_NIGHT' as const,
      chargeType: 'PACKAGE' as const,
      unitPrice: '1200.00',
      quantity: 1,
      subtotal: '1200.00',
    };
    const saved = {
      ...roomSnapshot,
      version: 4 as const,
      schedule: { checkInTime: '14:00', checkOutTime: '12:00' },
      stay: {
        ...roomSnapshot.stay,
        startDate: '2030-01-01',
        endDate: '2030-01-02',
      },
      pricing: { ...roomSnapshot.pricing, breakdown: [oldEntry] },
    };
    const result = await service.preparePaymentRequest(
      database as unknown as Prisma.TransactionClient,
      {
        packageId: roomSnapshot.package.id,
        startDate: '2030-01-01',
        endDate: '2030-01-03',
        guestCount: 2,
        firstName: 'Guest',
        lastName: 'Person',
        email: 'guest@example.com',
        phone: '+639171234567',
        selectedExtras: [],
      },
      saved,
    );
    expect(result.snapshot.pricing.packageSubtotal).toBe('3700.00');
    expect(result.snapshot.pricing.breakdown).toEqual([
      oldEntry,
      expect.objectContaining({ date: '2030-01-02', unitPrice: '2500.00' }),
    ]);
    expect(database.packagePriceRule.findMany).toHaveBeenCalledTimes(1);
  });

  it('snapshots current rates for a newly selected package', async () => {
    const newPackageId = '18cad0fb-c0f6-4198-9715-0809d5d5de46';
    database.package.findFirst.mockResolvedValue({
      id: newPackageId,
      name: 'New package',
      slug: 'new-room',
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal(2500),
      additionalGuestPrice: new Prisma.Decimal('300.00'),
      includedGuests: 2,
      maxGuests: 8,
      status: 'ACTIVE',
      inclusions: [],
      requirements: [],
    });
    const result = await service.preparePaymentRequest(
      database as unknown as Prisma.TransactionClient,
      {
        packageId: newPackageId,
        startDate: '2030-01-01',
        endDate: '2030-01-03',
        guestCount: 2,
        firstName: 'Guest',
        lastName: 'Person',
        email: 'guest@example.com',
        phone: '+639171234567',
      },
      roomSnapshot,
    );
    expect(result.snapshot.pricing.packageSubtotal).toBe('5000.00');
    expect(result.snapshot.package.name).toBe('New package');
  });

  describe('voucher discount calculation', () => {
    type DiscountResult = {
      discountAmount: Prisma.Decimal;
      allocations: Array<{
        type: 'PACKAGE' | 'ENTRANCE' | 'EXTRA';
        lineId: string;
        date: string | null;
        eligibleAmount: string;
        discountAmount: string;
      }>;
    };
    const calculate = (
      ...args: [unknown, unknown, unknown, Date[], unknown, Prisma.Decimal]
    ) =>
      (
        service as unknown as {
          calculateVoucherDiscount: (...values: typeof args) => DiscountResult;
        }
      ).calculateVoucherDiscount(...args);

    it('applies a percentage to the selected subtotal once', () => {
      const result = calculate(
        {
          discountType: 'PERCENTAGE',
          value: new Prisma.Decimal('10.00'),
          applicationBasis: 'SUBTOTAL',
          chargeScope: 'PACKAGE_AND_EXTRAS',
        },
        [
          {
            date: '2030-01-01',
            sourcePackageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
            sourcePackageName: 'Package',
            ruleId: null,
            ruleKind: 'BASE',
            rateName: 'Base',
            unit: 'PER_PACKAGE',
            unitPrice: '1000.00',
            quantity: 1,
            subtotal: '1000.00',
          },
          {
            date: '2030-01-01',
            sourcePackageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
            sourcePackageName: 'Package',
            ruleId: null,
            ruleKind: 'BASE',
            rateName: 'Entrance',
            unit: 'PER_GUEST',
            unitPrice: '100.00',
            quantity: 2,
            subtotal: '200.00',
          },
        ],
        [
          {
            id: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
            pricingMode: 'FLAT',
            unitPrice: '500.00',
            quantity: 1,
            subtotal: '500.00',
          },
        ],
        [new Date('2030-01-01T00:00:00.000Z')],
        'DAY_TOUR',
      );
      expect(result.discountAmount.toFixed(2)).toBe('170.00');
      expect(result.allocations).toEqual([
        {
          type: 'PACKAGE',
          lineId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
          date: '2030-01-01',
          eligibleAmount: '1000.00',
          discountAmount: '100.00',
        },
        {
          type: 'ENTRANCE',
          lineId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
          date: '2030-01-01',
          eligibleAmount: '200.00',
          discountAmount: '20.00',
        },
        {
          type: 'EXTRA',
          lineId: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
          date: '2030-01-01',
          eligibleAmount: '500.00',
          discountAmount: '50.00',
        },
      ]);
    });

    it('caps fixed per-night discounts independently and excludes non-nightly extras', () => {
      const result = calculate(
        {
          discountType: 'AMOUNT',
          value: new Prisma.Decimal('1000.00'),
          applicationBasis: 'PER_NIGHT',
          chargeScope: 'PACKAGE_AND_EXTRAS',
        },
        [
          {
            date: '2030-01-01',
            sourcePackageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
            sourcePackageName: 'Package',
            ruleId: null,
            ruleKind: 'BASE',
            rateName: 'Night one',
            unit: 'PER_NIGHT',
            unitPrice: '900.00',
            quantity: 1,
            subtotal: '900.00',
          },
          {
            date: '2030-01-02',
            sourcePackageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
            sourcePackageName: 'Package',
            ruleId: null,
            ruleKind: 'BASE',
            rateName: 'Night two',
            unit: 'PER_NIGHT',
            unitPrice: '1500.00',
            quantity: 1,
            subtotal: '1500.00',
          },
        ],
        [
          {
            id: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
            pricingMode: 'PER_NIGHT',
            unitPrice: '100.00',
            quantity: 2,
            subtotal: '200.00',
          },
          {
            id: 'c72a1f2c-6d3d-45a4-8d11-8f6e1488ecf8',
            pricingMode: 'FLAT',
            unitPrice: '500.00',
            quantity: 1,
            subtotal: '500.00',
          },
        ],
        [
          new Date('2030-01-01T00:00:00.000Z'),
          new Date('2030-01-02T00:00:00.000Z'),
        ],
        'OVERNIGHT',
      );
      expect(result.discountAmount.toFixed(2)).toBe('2000.00');
      expect(result.allocations).toEqual([
        {
          type: 'PACKAGE',
          lineId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
          date: '2030-01-01',
          eligibleAmount: '900.00',
          discountAmount: '900.00',
        },
        {
          type: 'EXTRA',
          lineId: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
          date: '2030-01-01',
          eligibleAmount: '100.00',
          discountAmount: '100.00',
        },
        {
          type: 'PACKAGE',
          lineId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
          date: '2030-01-02',
          eligibleAmount: '1500.00',
          discountAmount: '937.50',
        },
        {
          type: 'EXTRA',
          lineId: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
          date: '2030-01-02',
          eligibleAmount: '100.00',
          discountAmount: '62.50',
        },
      ]);
    });
  });
});
