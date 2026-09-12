import { BadRequestException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GuestProfilesService } from '../guests/guest-profiles.service';
import { ReservationsService } from './reservations.service';
import { ReservationExpirationService } from './reservation-expiration.service';
import { SettingsService } from '../settings/settings.service';

describe('ReservationsService availability', () => {
  const database = {
    package: { findFirst: jest.fn() },
    reservation: {
      aggregate: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
    },
    reservationAccommodationRequirement: { groupBy: jest.fn() },
    bookingPaymentRequest: { aggregate: jest.fn() },
    reservationUnitAssignment: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const guestProfiles = { findOrCreateForBooking: jest.fn() };
  const settings = {
    get: jest.fn().mockResolvedValue({
      dayTourDailyCapacity: 100,
      reservationDepositPercentage: 50,
      reservationPaymentWindowHours: 24,
    }),
  };
  const expiration = { expireDue: jest.fn(), expireOne: jest.fn() };
  const service = new ReservationsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    guestProfiles as unknown as GuestProfilesService,
    settings as unknown as SettingsService,
    expiration as unknown as ReservationExpirationService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.bookingPaymentRequest.aggregate.mockResolvedValue({
      _sum: { guestCount: 0 },
    });
    database.reservationUnitAssignment.findMany.mockResolvedValue([]);
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    guestProfiles.findOrCreateForBooking.mockResolvedValue({
      id: '8fec9ab6-14e6-4b1a-8192-bd797693369e',
    });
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
        status: { in: ['PENDING', 'CONFIRMED'] },
      },
      _sum: { guestCount: true },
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
    database.bookingPaymentRequest.aggregate.mockResolvedValue({
      _sum: { guestCount: 8 },
    });
    const result = await service.checkPackageAvailability('basic-day-tour', {
      startDate: '2026-10-01',
      guestCount: 3,
    });
    expect(result).toMatchObject({
      available: false,
      dayTourCapacity: { reserved: 98, remaining: 2 },
    });
    expect(database.bookingPaymentRequest.aggregate).toHaveBeenCalledWith({
      where: {
        packageType: 'DAY_TOUR',
        startDate: new Date('2026-10-01T00:00:00.000Z'),
        status: 'PENDING_REVIEW',
      },
      _sum: { guestCount: true },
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
        basePrice: null,
        weekdayPricePerGuest: new Prisma.Decimal('600.00'),
        weekendPricePerGuest: new Prisma.Decimal('700.00'),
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
          version: 1,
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
          status: { in: ['PENDING', 'CONFIRMED'] },
          startDate: { lt: new Date('2026-09-07T00:00:00.000Z') },
          endDate: { gt: new Date('2026-09-05T00:00:00.000Z') },
        },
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
      weekdayPricePerGuest: null,
      weekendPricePerGuest: null,
      includedGuests: null,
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
    expect(result.pricing).toEqual({
      basePricePerNight: '12500.00',
      chargedEntranceGuestCount: 0,
      packageSubtotal: '37500.00',
      entranceSubtotal: '0.00',
      totalAmount: '37500.00',
    });
    expect(result.deposit).toEqual({
      percentage: 50,
      requiredAmount: '18750.00',
      paymentWindowHours: 24,
    });
  });

  it('creates a weekend Basic Day Tour with a locked price snapshot', async () => {
    let createdData: Record<string, unknown> | undefined;
    database.package.findFirst.mockResolvedValue({
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      name: 'Basic Day Tour',
      slug: 'basic-day-tour',
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
      basePrice: null,
      weekdayPricePerGuest: new Prisma.Decimal('250.00'),
      weekendPricePerGuest: new Prisma.Decimal('300.00'),
      includedGuests: null,
      maxGuests: null,
      inclusions: [],
      requirements: [],
    });
    database.reservation.aggregate.mockResolvedValue({
      _sum: { guestCount: 20 },
    });
    database.reservation.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => {
        createdData = data;
        return {
          id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
          bookingReference: data.bookingReference,
          status: 'PENDING',
          packageId: data.packageId,
          packageName: data.packageName,
          packageType: data.packageType,
          pricingMode: data.pricingMode,
          startDate: data.startDate,
          endDate: data.endDate,
          guestCount: data.guestCount,
          contactFirstName: data.contactFirstName,
          contactLastName: data.contactLastName,
          contactEmail: data.contactEmail,
          contactPhone: data.contactPhone,
          specialRequests: null,
          packageBasePrice: null,
          entrancePricePerGuest: data.entrancePricePerGuest,
          includedGuests: null,
          chargedEntranceGuestCount: data.chargedEntranceGuestCount,
          packageSubtotal: data.packageSubtotal,
          entranceSubtotal: data.entranceSubtotal,
          totalAmount: data.totalAmount,
          depositPercentage: data.depositPercentage,
          requiredDepositAmount: data.requiredDepositAmount,
          paymentDeadline: data.paymentDeadline,
          inclusions: [],
          accommodationRequirements: [],
          payments: [],
          _count: { occupants: 0 },
          createdAt: new Date('2026-08-25T08:00:00.000Z'),
        };
      },
    );

    const result = await service.createPublic(
      {
        packageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
        startDate: '2026-09-05',
        guestCount: 4,
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
      },
      { ipAddress: '127.0.0.1', userAgent: 'test' },
    );

    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(database.$queryRaw.mock.calls)).toContain(
      '::text AS lock',
    );
    expect(createdData).toMatchObject({
      guestProfileId: '8fec9ab6-14e6-4b1a-8192-bd797693369e',
      chargedEntranceGuestCount: 4,
      entrancePricePerGuest: new Prisma.Decimal('300.00'),
      entranceSubtotal: new Prisma.Decimal('1200.00'),
      totalAmount: new Prisma.Decimal('1200.00'),
      depositPercentage: 50,
      requiredDepositAmount: new Prisma.Decimal('600.00'),
    });
    expect(createdData?.paymentDeadline).toBeInstanceOf(Date);
    expect(result.bookingReference).toMatch(/^MUNI-[A-F0-9]{16}$/);
    expect(result.occupantRegistration).toEqual({
      expectedCount: 4,
      registeredCount: 0,
      complete: false,
    });
    expect(guestProfiles.findOrCreateForBooking).toHaveBeenCalledWith(
      database,
      {
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
      },
      { ipAddress: '127.0.0.1', userAgent: 'test' },
    );
    expect(result.pricing).toEqual({
      chargedEntranceGuestCount: 4,
      packageSubtotal: '0.00',
      entranceSubtotal: '1200.00',
      totalAmount: '1200.00',
    });
    expect(result.paymentSummary).toEqual({
      paidAmount: '0.00',
      refundedAmount: '0.00',
      netPaidAmount: '0.00',
      balanceDue: '1200.00',
      state: 'UNPAID',
    });
    expect(result.deposit).toEqual(
      expect.objectContaining({
        percentage: 50,
        requiredAmount: '600.00',
        satisfied: false,
      }),
    );
    expect(typeof result.deposit.paymentDeadline).toBe('string');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESERVATION_CREATED',
        targetId: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
      }),
      database,
    );

    const staffId = await service.createStaff(
      {
        sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
        sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
        type: 'access',
        role: 'FRONT_DESK',
        permissions: ['reservations:create'],
        mustChangePassword: false,
      },
      {
        packageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
        startDate: '2026-09-05',
        guestCount: 4,
        firstName: 'Maria',
        lastName: 'Santos',
        email: 'maria@example.com',
        phone: '+639171234567',
      },
      { ipAddress: '127.0.0.1' },
    );
    expect(staffId).toBe('ae453ebd-aec4-46bb-8329-b8d1b8b7fa80');
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        actorUserId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
        action: 'RESERVATION_CREATED',
      }),
      database,
    );
  });

  it('looks up a reservation using both reference and normalized email', async () => {
    database.reservation.findFirst.mockResolvedValue(null);

    await expect(
      service.lookupPublic({
        bookingReference: 'MUNI-ABCD1234EF567890',
        email: 'maria@example.com',
      }),
    ).rejects.toThrow('Reservation not found');
    expect(database.reservation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          bookingReference: 'MUNI-ABCD1234EF567890',
          contactEmail: 'maria@example.com',
        },
      }),
    );
  });
});
