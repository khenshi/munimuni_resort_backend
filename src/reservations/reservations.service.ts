import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import {
  AccommodationUnitStatus,
  PackagePricingMode,
  PackageStatus,
  PackageType,
  ReservationStatus,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { GuestProfilesService } from '../guests/guest-profiles.service';
import { SettingsService } from '../settings/settings.service';
import {
  calculatePaymentSummary,
  paymentSummaryPaymentsSelect,
  toPaymentSummaryResponse,
} from '../payments/payment-summary';
import {
  CheckPackageAvailabilityQueryDto,
  CreatePublicReservationDto,
  LookupPublicReservationDto,
  PackageAvailabilityResponseDto,
  PublicReservationResponseDto,
  PublicReservationQuoteResponseDto,
  QuotePublicReservationDto,
} from './dto/reservations.dto';
import { ReservationExpirationService } from './reservation-expiration.service';
import {
  BookingPaymentSnapshot,
  bookingPaymentSnapshotSchema,
} from './booking-payment-snapshot';

const BLOCKING_STATUSES = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
];
const reservationPackageSelect = {
  id: true,
  status: true,
  name: true,
  slug: true,
  type: true,
  pricingMode: true,
  basePrice: true,
  weekdayPricePerGuest: true,
  weekendPricePerGuest: true,
  includedGuests: true,
  maxGuests: true,
  inclusions: {
    select: { text: true, position: true },
    orderBy: { position: 'asc' as const },
  },
  requirements: {
    select: {
      quantity: true,
      accommodationType: {
        select: {
          id: true,
          name: true,
          maxGuests: true,
          _count: {
            select: {
              units: { where: { status: AccommodationUnitStatus.ACTIVE } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.PackageSelect;
const reservationSelect = {
  id: true,
  bookingReference: true,
  status: true,
  packageId: true,
  packageName: true,
  packageType: true,
  pricingMode: true,
  startDate: true,
  endDate: true,
  guestCount: true,
  contactFirstName: true,
  contactLastName: true,
  contactEmail: true,
  contactPhone: true,
  specialRequests: true,
  packageBasePrice: true,
  entrancePricePerGuest: true,
  includedGuests: true,
  chargedEntranceGuestCount: true,
  packageSubtotal: true,
  entranceSubtotal: true,
  totalAmount: true,
  depositPercentage: true,
  requiredDepositAmount: true,
  paymentDeadline: true,
  inclusions: {
    select: { text: true },
    orderBy: { position: 'asc' as const },
  },
  accommodationRequirements: {
    select: {
      accommodationTypeId: true,
      accommodationTypeName: true,
      maxGuestsPerUnit: true,
      quantity: true,
    },
    orderBy: { accommodationTypeName: 'asc' as const },
  },
  payments: { select: paymentSummaryPaymentsSelect },
  _count: { select: { occupants: true } },
  createdAt: true,
} satisfies Prisma.ReservationSelect;

type ReservationPackage = Prisma.PackageGetPayload<{
  select: typeof reservationPackageSelect;
}>;
type ReservationRecord = Prisma.ReservationGetPayload<{
  select: typeof reservationSelect;
}>;
type ReservationDatabase = Prisma.TransactionClient;

@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly guestProfiles: GuestProfilesService,
    private readonly settings: SettingsService,
    private readonly expiration: ReservationExpirationService,
  ) {}

  // Called inside the submission transaction. Reuse the authoritative booking
  // rules without creating a reservation, guest profile, or verified payment.
  async preparePaymentRequest(
    transaction: Prisma.TransactionClient,
    dto: CreatePublicReservationDto,
  ): Promise<{ snapshot: BookingPaymentSnapshot; available: boolean }> {
    const packageRecord = await transaction.package.findFirst({
      where: { id: dto.packageId },
      select: reservationPackageSelect,
    });
    if (!packageRecord) throw new NotFoundException('Package not found');
    const { startDate, endDate } = this.resolveDates(packageRecord, dto);
    await this.lockAvailability(transaction, packageRecord, startDate);
    const settings = await this.settings.get(transaction);
    const availability = await this.calculateAvailability(
      transaction,
      packageRecord,
      startDate,
      endDate,
      dto.guestCount,
      settings.dayTourDailyCapacity,
    );
    const pricing = await this.calculatePricing(
      transaction,
      packageRecord,
      startDate,
      endDate,
      dto.guestCount,
    );
    const snapshot = bookingPaymentSnapshotSchema.parse({
      version: 1,
      package: {
        id: packageRecord.id,
        name: packageRecord.name,
        type: packageRecord.type,
        pricingMode: packageRecord.pricingMode,
        basePrice: pricing.packageBasePrice?.toFixed(2) ?? null,
        entrancePricePerGuest:
          pricing.entrancePricePerGuest?.toFixed(2) ?? null,
        includedGuests: packageRecord.includedGuests,
        inclusions: packageRecord.inclusions,
        accommodationRequirements: packageRecord.requirements.map(
          ({ accommodationType, quantity }) => ({
            accommodationTypeId: accommodationType.id,
            accommodationTypeName: accommodationType.name,
            maxGuestsPerUnit: accommodationType.maxGuests,
            quantity,
          }),
        ),
      },
      stay: {
        startDate: this.toDateString(startDate),
        endDate: this.toDateString(endDate),
        guestCount: dto.guestCount,
        numberOfNights: this.numberOfNights(
          packageRecord.type,
          startDate,
          endDate,
        ),
      },
      contact: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email,
        phone: dto.phone,
      },
      specialRequests: dto.specialRequests ?? null,
      pricing: {
        chargedEntranceGuestCount: pricing.chargedEntranceGuestCount,
        packageSubtotal: pricing.packageSubtotal.toFixed(2),
        entranceSubtotal: pricing.entranceSubtotal.toFixed(2),
        totalAmount: pricing.totalAmount.toFixed(2),
      },
      policy: {
        fullPaymentRequired: true,
        dayTourDailyCapacity: settings.dayTourDailyCapacity,
      },
    });
    return {
      snapshot,
      available:
        packageRecord.status === PackageStatus.ACTIVE && availability.available,
    };
  }

  async createFromReviewedPayment(
    transaction: Prisma.TransactionClient,
    requestId: string,
    snapshot: BookingPaymentSnapshot,
    actor: AccessTokenPayload,
    context: SessionContext,
  ): Promise<{ id: string; bookingReference: string }> {
    const holds = await this.lockPaymentRequestHolds(
      transaction,
      requestId,
      snapshot,
    );
    const requirements = snapshot.package.accommodationRequirements;
    const expectedUnits = requirements.reduce(
      (total, item) => total + item.quantity,
      0,
    );
    if (
      holds.length !== expectedUnits ||
      holds.some(
        (hold) =>
          !hold.blocksAvailability ||
          this.toDateString(hold.startDate) !== snapshot.stay.startDate ||
          this.toDateString(hold.endDate) !== snapshot.stay.endDate ||
          hold.accommodationUnit.status !== AccommodationUnitStatus.ACTIVE ||
          !requirements.some(
            (item) =>
              item.accommodationTypeId ===
              hold.accommodationUnit.accommodationTypeId,
          ),
      ) ||
      requirements.some(
        (item) =>
          holds.filter(
            (hold) =>
              hold.accommodationUnit.accommodationTypeId ===
              item.accommodationTypeId,
          ).length !== item.quantity,
      )
    ) {
      throw new ConflictException(
        'The payment request no longer has valid held accommodation units',
      );
    }
    const profile = await this.guestProfiles.findOrCreateForBooking(
      transaction,
      snapshot.contact,
      context,
    );
    const record = await transaction.reservation.create({
      data: {
        bookingReference: this.generateBookingReference(),
        guestProfileId: profile.id,
        status: ReservationStatus.CONFIRMED,
        confirmedAt: new Date(),
        packageId: snapshot.package.id,
        packageName: snapshot.package.name,
        packageType: snapshot.package.type,
        pricingMode: snapshot.package.pricingMode,
        startDate: this.toDatabaseDate(snapshot.stay.startDate),
        endDate: this.toDatabaseDate(snapshot.stay.endDate),
        guestCount: snapshot.stay.guestCount,
        contactFirstName: snapshot.contact.firstName,
        contactLastName: snapshot.contact.lastName,
        contactEmail: snapshot.contact.email,
        contactPhone: snapshot.contact.phone,
        specialRequests: snapshot.specialRequests,
        packageBasePrice: snapshot.package.basePrice,
        entrancePricePerGuest: snapshot.package.entrancePricePerGuest,
        includedGuests: snapshot.package.includedGuests,
        chargedEntranceGuestCount: snapshot.pricing.chargedEntranceGuestCount,
        packageSubtotal: snapshot.pricing.packageSubtotal,
        entranceSubtotal: snapshot.pricing.entranceSubtotal,
        totalAmount: snapshot.pricing.totalAmount,
        depositPercentage: 100,
        requiredDepositAmount: snapshot.pricing.totalAmount,
        paymentDeadline: null,
        inclusions: { create: snapshot.package.inclusions },
        accommodationRequirements: { create: requirements },
      },
      select: {
        id: true,
        bookingReference: true,
        accommodationRequirements: {
          select: { id: true, accommodationTypeId: true },
        },
      },
    });
    for (const hold of holds) {
      const requirement = record.accommodationRequirements.find(
        (item) =>
          item.accommodationTypeId ===
          hold.accommodationUnit.accommodationTypeId,
      );
      if (!requirement)
        throw new ConflictException(
          'Held unit has no saved reservation requirement',
        );
      // Change ownership in place. Dates/blocking remain unchanged, so there is
      // no release/reacquire gap and the exclusion constraint stays effective.
      await transaction.reservationUnitAssignment.update({
        where: { id: hold.id },
        data: {
          bookingPaymentRequestId: null,
          reservationRequirementId: requirement.id,
        },
      });
    }
    await this.audit.record(
      {
        actorUserId: actor.sub,
        action: 'RESERVATION_CREATED',
        targetType: 'RESERVATION',
        targetId: record.id,
        details: {
          paymentRequestId: requestId,
          packageId: snapshot.package.id,
          packageType: snapshot.package.type,
          startDate: snapshot.stay.startDate,
          endDate: snapshot.stay.endDate,
          guestCount: snapshot.stay.guestCount,
          totalAmount: snapshot.pricing.totalAmount,
          status: ReservationStatus.CONFIRMED,
        },
        context,
      },
      transaction,
    );
    return { id: record.id, bookingReference: record.bookingReference };
  }

  async releasePaymentRequestHolds(
    transaction: Prisma.TransactionClient,
    requestId: string,
    snapshot: BookingPaymentSnapshot,
  ): Promise<void> {
    await this.lockPaymentRequestHolds(transaction, requestId, snapshot);
    await transaction.reservationUnitAssignment.updateMany({
      where: { bookingPaymentRequestId: requestId, blocksAvailability: true },
      data: { blocksAvailability: false },
    });
  }

  private async lockPaymentRequestHolds(
    transaction: Prisma.TransactionClient,
    requestId: string,
    snapshot: BookingPaymentSnapshot,
  ) {
    await this.lockAvailability(
      transaction,
      {
        type: snapshot.package.type,
        requirements: snapshot.package.accommodationRequirements.map(
          (item) => ({ accommodationType: { id: item.accommodationTypeId } }),
        ),
      },
      this.toDatabaseDate(snapshot.stay.startDate),
    );
    const holds = await transaction.reservationUnitAssignment.findMany({
      where: { bookingPaymentRequestId: requestId },
      select: { id: true, accommodationUnitId: true },
    });
    for (const unitId of holds.map((hold) => hold.accommodationUnitId).sort()) {
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${unitId}`}, 0))::text AS lock`,
      );
    }
    return transaction.reservationUnitAssignment.findMany({
      where: { bookingPaymentRequestId: requestId },
      select: {
        id: true,
        blocksAvailability: true,
        startDate: true,
        endDate: true,
        accommodationUnit: {
          select: { accommodationTypeId: true, status: true },
        },
      },
    });
  }

  async checkPackageAvailability(
    slug: string,
    query: CheckPackageAvailabilityQueryDto,
  ): Promise<PackageAvailabilityResponseDto> {
    await this.expiration.expireDue();
    const packageRecord = await this.prisma.package.findFirst({
      where: { slug, status: PackageStatus.ACTIVE },
      select: reservationPackageSelect,
    });
    if (!packageRecord) throw new NotFoundException('Package not found');

    const { startDate, endDate } = this.resolveDates(packageRecord, query);
    const settings = await this.settings.get();
    return this.calculateAvailability(
      this.prisma,
      packageRecord,
      startDate,
      endDate,
      query.guestCount,
      settings.dayTourDailyCapacity,
    );
  }

  async createPublic(
    dto: CreatePublicReservationDto,
    context: SessionContext,
  ): Promise<PublicReservationResponseDto> {
    const created = await this.createReservation(dto, context);
    return created.response;
  }

  async quotePublic(
    dto: QuotePublicReservationDto,
  ): Promise<PublicReservationQuoteResponseDto> {
    await this.expiration.expireDue();
    const packageRecord = await this.prisma.package.findFirst({
      where: { id: dto.packageId, status: PackageStatus.ACTIVE },
      select: reservationPackageSelect,
    });
    if (!packageRecord) throw new NotFoundException('Package not found');

    const { startDate, endDate } = this.resolveDates(packageRecord, dto);
    const settings = await this.settings.get();
    const availability = await this.calculateAvailability(
      this.prisma,
      packageRecord,
      startDate,
      endDate,
      dto.guestCount,
      settings.dayTourDailyCapacity,
    );
    const pricing = await this.calculatePricing(
      this.prisma,
      packageRecord,
      startDate,
      endDate,
      dto.guestCount,
    );
    const requiredDepositAmount = pricing.totalAmount
      .mul(settings.reservationDepositPercentage)
      .div(100)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    return {
      package: {
        id: packageRecord.id,
        name: packageRecord.name,
        type: packageRecord.type,
        pricingMode: packageRecord.pricingMode,
      },
      stay: {
        startDate: this.toDateString(startDate),
        endDate: this.toDateString(endDate),
        guestCount: dto.guestCount,
        numberOfNights: this.numberOfNights(
          packageRecord.type,
          startDate,
          endDate,
        ),
      },
      availability: {
        available: availability.available,
        unavailableReasons: availability.unavailableReasons,
        dayTourCapacity: availability.dayTourCapacity,
        accommodationCapacity: availability.accommodationCapacity,
      },
      pricing: {
        basePricePerNight:
          packageRecord.type === PackageType.OVERNIGHT
            ? (pricing.packageBasePrice?.toFixed(2) ?? null)
            : null,
        chargedEntranceGuestCount: pricing.chargedEntranceGuestCount,
        packageSubtotal: pricing.packageSubtotal.toFixed(2),
        entranceSubtotal: pricing.entranceSubtotal.toFixed(2),
        totalAmount: pricing.totalAmount.toFixed(2),
      },
      deposit: {
        percentage: settings.reservationDepositPercentage,
        requiredAmount: requiredDepositAmount.toFixed(2),
        paymentWindowHours: settings.reservationPaymentWindowHours,
      },
    };
  }

  async createStaff(
    actor: AccessTokenPayload,
    dto: CreatePublicReservationDto,
    context: SessionContext,
  ): Promise<string> {
    const created = await this.createReservation(dto, context, actor.sub);
    return created.id;
  }

  private async createReservation(
    dto: CreatePublicReservationDto,
    context: SessionContext,
    actorUserId?: string,
  ): Promise<{ id: string; response: PublicReservationResponseDto }> {
    await this.expiration.expireDue();
    return this.prisma.$transaction(
      async (transaction) => {
        const packageRecord = await transaction.package.findFirst({
          where: { id: dto.packageId, status: PackageStatus.ACTIVE },
          select: reservationPackageSelect,
        });
        if (!packageRecord) throw new NotFoundException('Package not found');

        const { startDate, endDate } = this.resolveDates(packageRecord, dto);
        const settings = await this.settings.get(transaction);
        await this.lockAvailability(transaction, packageRecord, startDate);
        const availability = await this.calculateAvailability(
          transaction,
          packageRecord,
          startDate,
          endDate,
          dto.guestCount,
          settings.dayTourDailyCapacity,
        );
        if (!availability.available) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            message: 'The selected package is no longer available',
            unavailableReasons: availability.unavailableReasons,
          });
        }

        const pricing = await this.calculatePricing(
          transaction,
          packageRecord,
          startDate,
          endDate,
          dto.guestCount,
        );
        const depositPercentage = settings.reservationDepositPercentage;
        const paymentWindowHours = settings.reservationPaymentWindowHours;
        const requiredDepositAmount = pricing.totalAmount
          .mul(depositPercentage)
          .div(100)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        const paymentDeadline = new Date(
          Date.now() + paymentWindowHours * 60 * 60 * 1000,
        );
        const guestProfile = await this.guestProfiles.findOrCreateForBooking(
          transaction,
          {
            firstName: dto.firstName,
            lastName: dto.lastName,
            email: dto.email,
            phone: dto.phone,
          },
          context,
        );
        const record = await transaction.reservation.create({
          data: {
            bookingReference: this.generateBookingReference(),
            guestProfileId: guestProfile.id,
            packageId: packageRecord.id,
            packageName: packageRecord.name,
            packageType: packageRecord.type,
            pricingMode: packageRecord.pricingMode,
            startDate,
            endDate,
            guestCount: dto.guestCount,
            contactFirstName: dto.firstName,
            contactLastName: dto.lastName,
            contactEmail: dto.email,
            contactPhone: dto.phone,
            specialRequests: dto.specialRequests,
            packageBasePrice: pricing.packageBasePrice,
            entrancePricePerGuest: pricing.entrancePricePerGuest,
            includedGuests: packageRecord.includedGuests,
            chargedEntranceGuestCount: pricing.chargedEntranceGuestCount,
            packageSubtotal: pricing.packageSubtotal,
            entranceSubtotal: pricing.entranceSubtotal,
            totalAmount: pricing.totalAmount,
            depositPercentage,
            requiredDepositAmount,
            paymentDeadline,
            inclusions: {
              create: packageRecord.inclusions.map(({ text, position }) => ({
                text,
                position,
              })),
            },
            accommodationRequirements: {
              create: packageRecord.requirements.map(
                ({ accommodationType, quantity }) => ({
                  accommodationTypeId: accommodationType.id,
                  accommodationTypeName: accommodationType.name,
                  maxGuestsPerUnit: accommodationType.maxGuests,
                  quantity,
                }),
              ),
            },
          },
          select: reservationSelect,
        });
        await this.audit.record(
          {
            actorUserId,
            action: 'RESERVATION_CREATED',
            targetType: 'RESERVATION',
            targetId: record.id,
            details: {
              packageId: record.packageId,
              packageType: record.packageType,
              startDate: this.toDateString(record.startDate),
              endDate: this.toDateString(record.endDate),
              guestCount: record.guestCount,
              totalAmount: record.totalAmount.toFixed(2),
            },
            context,
          },
          transaction,
        );
        return { id: record.id, response: this.toPublicResponse(record) };
      },
      { timeout: 10_000 },
    );
  }

  async lookupPublic(
    dto: LookupPublicReservationDto,
  ): Promise<PublicReservationResponseDto> {
    let record = await this.prisma.reservation.findFirst({
      where: {
        bookingReference: dto.bookingReference,
        contactEmail: dto.email,
      },
      select: reservationSelect,
    });
    if (!record) throw new NotFoundException('Reservation not found');
    await this.expiration.expireOne(record.id);
    record = await this.prisma.reservation.findFirst({
      where: {
        bookingReference: dto.bookingReference,
        contactEmail: dto.email,
      },
      select: reservationSelect,
    });
    if (!record) throw new NotFoundException('Reservation not found');
    return this.toPublicResponse(record);
  }

  private resolveDates(
    packageRecord: Pick<ReservationPackage, 'type'>,
    input: { startDate: string; endDate?: string },
  ): { startDate: Date; endDate: Date } {
    const startDate = this.toDatabaseDate(input.startDate);
    if (packageRecord.type === PackageType.DAY_TOUR) {
      if (input.endDate) {
        throw new BadRequestException('Day tours use one service date');
      }
      return { startDate, endDate: this.addDays(startDate, 1) };
    }
    if (!input.endDate) {
      throw new BadRequestException('Overnight packages require an end date');
    }
    return { startDate, endDate: this.toDatabaseDate(input.endDate) };
  }

  private async lockAvailability(
    transaction: ReservationDatabase,
    packageRecord: {
      type: PackageType;
      requirements: Array<{ accommodationType: { id: string } }>;
    },
    startDate: Date,
  ): Promise<void> {
    const keys = packageRecord.requirements.map(
      ({ accommodationType }) => `accommodation-type:${accommodationType.id}`,
    );
    if (packageRecord.type === PackageType.DAY_TOUR) {
      keys.push(`day-tour:${this.toDateString(startDate)}`);
    }
    keys.sort();
    for (const key of keys) {
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text AS lock`,
      );
    }
  }

  private async calculateAvailability(
    database: ReservationDatabase,
    packageRecord: ReservationPackage,
    startDate: Date,
    endDate: Date,
    guestCount: number,
    dayTourDailyCapacity: number,
  ): Promise<PackageAvailabilityResponseDto> {
    if (packageRecord.type === PackageType.DAY_TOUR) {
      return this.checkDayTourAvailability(
        database,
        packageRecord,
        startDate,
        endDate,
        guestCount,
        dayTourDailyCapacity,
      );
    }
    return this.checkOvernightAvailability(
      database,
      packageRecord,
      startDate,
      endDate,
      guestCount,
    );
  }

  private async checkDayTourAvailability(
    database: ReservationDatabase,
    packageRecord: ReservationPackage,
    startDate: Date,
    endDate: Date,
    guestCount: number,
    dayTourDailyCapacity: number,
  ): Promise<PackageAvailabilityResponseDto> {
    const totals = await database.reservation.aggregate({
      where: {
        packageType: PackageType.DAY_TOUR,
        startDate,
        status: { in: BLOCKING_STATUSES },
      },
      _sum: { guestCount: true },
    });
    const reviewHolds = await database.bookingPaymentRequest.aggregate({
      where: {
        packageType: PackageType.DAY_TOUR,
        startDate,
        status: 'PENDING_REVIEW',
      },
      _sum: { guestCount: true },
    });
    const reserved =
      (totals._sum.guestCount ?? 0) + (reviewHolds._sum.guestCount ?? 0);
    const remaining = Math.max(dayTourDailyCapacity - reserved, 0);
    const accommodationCapacity = await this.accommodationCapacity(
      database,
      packageRecord,
      startDate,
      endDate,
    );
    const unavailableReasons: Array<
      'DAY_TOUR_CAPACITY_EXCEEDED' | 'ACCOMMODATION_UNAVAILABLE'
    > = [];
    if (guestCount > remaining) {
      unavailableReasons.push('DAY_TOUR_CAPACITY_EXCEEDED');
    }
    if (
      accommodationCapacity.some(
        ({ requiredUnits, availableUnits }) => availableUnits < requiredUnits,
      )
    ) {
      unavailableReasons.push('ACCOMMODATION_UNAVAILABLE');
    }

    return {
      package: {
        id: packageRecord.id,
        slug: packageRecord.slug,
        type: packageRecord.type,
      },
      startDate: this.toDateString(startDate),
      endDate: this.toDateString(endDate),
      requestedGuests: guestCount,
      available: unavailableReasons.length === 0,
      unavailableReasons,
      dayTourCapacity: {
        limit: dayTourDailyCapacity,
        reserved,
        remaining,
      },
      accommodationCapacity,
    };
  }

  private async checkOvernightAvailability(
    database: ReservationDatabase,
    packageRecord: ReservationPackage,
    startDate: Date,
    endDate: Date,
    guestCount: number,
  ): Promise<PackageAvailabilityResponseDto> {
    const accommodationCapacity = await this.accommodationCapacity(
      database,
      packageRecord,
      startDate,
      endDate,
    );
    const unavailableReasons: Array<
      'GUEST_LIMIT_EXCEEDED' | 'ACCOMMODATION_UNAVAILABLE'
    > = [];
    if (
      packageRecord.maxGuests === null ||
      guestCount > packageRecord.maxGuests
    ) {
      unavailableReasons.push('GUEST_LIMIT_EXCEEDED');
    }
    if (
      accommodationCapacity.some(
        ({ requiredUnits, availableUnits }) => availableUnits < requiredUnits,
      )
    ) {
      unavailableReasons.push('ACCOMMODATION_UNAVAILABLE');
    }

    return {
      package: {
        id: packageRecord.id,
        slug: packageRecord.slug,
        type: packageRecord.type,
      },
      startDate: this.toDateString(startDate),
      endDate: this.toDateString(endDate),
      requestedGuests: guestCount,
      available: unavailableReasons.length === 0,
      unavailableReasons,
      dayTourCapacity: null,
      accommodationCapacity,
    };
  }

  private async accommodationCapacity(
    database: ReservationDatabase,
    packageRecord: ReservationPackage,
    startDate: Date,
    endDate: Date,
  ): Promise<PackageAvailabilityResponseDto['accommodationCapacity']> {
    if (packageRecord.requirements.length === 0) return [];
    const requirementTotals =
      await database.reservationAccommodationRequirement.groupBy({
        by: ['accommodationTypeId'],
        where: {
          accommodationTypeId: {
            in: packageRecord.requirements.map(
              ({ accommodationType }) => accommodationType.id,
            ),
          },
          reservation: {
            status: { in: BLOCKING_STATUSES },
            startDate: { lt: endDate },
            endDate: { gt: startDate },
          },
        },
        _sum: { quantity: true },
      });
    const reviewHolds = await database.reservationUnitAssignment.findMany({
      where: {
        blocksAvailability: true,
        startDate: { lt: endDate },
        endDate: { gt: startDate },
        bookingPaymentRequest: { status: 'PENDING_REVIEW' },
        accommodationUnit: {
          accommodationTypeId: {
            in: packageRecord.requirements.map(
              ({ accommodationType }) => accommodationType.id,
            ),
          },
        },
      },
      select: { accommodationUnit: { select: { accommodationTypeId: true } } },
    });
    return packageRecord.requirements.map(({ accommodationType, quantity }) => {
      const reservedUnits =
        requirementTotals.find(
          ({ accommodationTypeId }) =>
            accommodationTypeId === accommodationType.id,
        )?._sum.quantity ?? 0;
      const heldUnits = reviewHolds.filter(
        ({ accommodationUnit }) =>
          accommodationUnit.accommodationTypeId === accommodationType.id,
      ).length;
      return {
        accommodationTypeId: accommodationType.id,
        accommodationTypeName: accommodationType.name,
        requiredUnits: quantity,
        activeUnits: accommodationType._count.units,
        reservedUnits: reservedUnits + heldUnits,
        availableUnits: Math.max(
          accommodationType._count.units - reservedUnits - heldUnits,
          0,
        ),
      };
    });
  }

  private async calculatePricing(
    database: ReservationDatabase,
    packageRecord: ReservationPackage,
    startDate: Date,
    endDate: Date,
    guestCount: number,
  ): Promise<{
    packageBasePrice: Prisma.Decimal | null;
    entrancePricePerGuest: Prisma.Decimal | null;
    chargedEntranceGuestCount: number;
    packageSubtotal: Prisma.Decimal;
    entranceSubtotal: Prisma.Decimal;
    totalAmount: Prisma.Decimal;
  }> {
    const zero = new Prisma.Decimal(0);
    if (packageRecord.type === PackageType.OVERNIGHT) {
      if (!packageRecord.basePrice) {
        throw new ConflictException('Package pricing is incomplete');
      }
      const packageSubtotal = packageRecord.basePrice.mul(
        this.numberOfNights(packageRecord.type, startDate, endDate),
      );
      return {
        packageBasePrice: packageRecord.basePrice,
        entrancePricePerGuest: null,
        chargedEntranceGuestCount: 0,
        packageSubtotal,
        entranceSubtotal: zero,
        totalAmount: packageSubtotal,
      };
    }

    const entrancePrice =
      packageRecord.pricingMode === PackagePricingMode.PER_PERSON
        ? this.priceForDate(packageRecord, startDate)
        : await this.findBasicEntrancePrice(database, startDate);
    const chargedEntranceGuestCount =
      packageRecord.pricingMode === PackagePricingMode.PER_PERSON
        ? guestCount
        : Math.max(guestCount - (packageRecord.includedGuests ?? 0), 0);
    const packageSubtotal = packageRecord.basePrice ?? zero;
    const entranceSubtotal = entrancePrice.mul(chargedEntranceGuestCount);

    return {
      packageBasePrice: packageRecord.basePrice,
      entrancePricePerGuest: entrancePrice,
      chargedEntranceGuestCount,
      packageSubtotal,
      entranceSubtotal,
      totalAmount: packageSubtotal.add(entranceSubtotal),
    };
  }

  private async findBasicEntrancePrice(
    database: ReservationDatabase,
    startDate: Date,
  ): Promise<Prisma.Decimal> {
    const basicPackages = await database.package.findMany({
      where: {
        type: PackageType.DAY_TOUR,
        pricingMode: PackagePricingMode.PER_PERSON,
        status: PackageStatus.ACTIVE,
      },
      select: { weekdayPricePerGuest: true, weekendPricePerGuest: true },
      take: 2,
    });
    if (basicPackages.length !== 1) {
      throw new ConflictException(
        'Exactly one active Basic Day Tour is required for extra-guest pricing',
      );
    }
    return this.priceForDate(basicPackages[0], startDate);
  }

  private priceForDate(
    prices: {
      weekdayPricePerGuest: Prisma.Decimal | null;
      weekendPricePerGuest: Prisma.Decimal | null;
    },
    date: Date,
  ): Prisma.Decimal {
    const day = date.getUTCDay();
    const price =
      day === 0 || day === 6
        ? prices.weekendPricePerGuest
        : prices.weekdayPricePerGuest;
    if (!price) throw new ConflictException('Package pricing is incomplete');
    return price;
  }

  private toPublicResponse(
    record: ReservationRecord,
  ): PublicReservationResponseDto {
    const paymentSummary = calculatePaymentSummary(record);
    return {
      bookingReference: record.bookingReference,
      status: record.status,
      package: {
        id: record.packageId,
        name: record.packageName,
        type: record.packageType,
        pricingMode: record.pricingMode,
        basePrice: record.packageBasePrice?.toFixed(2) ?? null,
        entrancePricePerGuest: record.entrancePricePerGuest?.toFixed(2) ?? null,
        includedGuests: record.includedGuests,
        inclusions: record.inclusions.map(({ text }) => text),
        accommodationRequirements: record.accommodationRequirements,
      },
      stay: {
        startDate: this.toDateString(record.startDate),
        endDate: this.toDateString(record.endDate),
        guestCount: record.guestCount,
        numberOfNights: this.numberOfNights(
          record.packageType,
          record.startDate,
          record.endDate,
        ),
      },
      contact: {
        firstName: record.contactFirstName,
        lastName: record.contactLastName,
        email: record.contactEmail,
        phone: record.contactPhone,
      },
      specialRequests: record.specialRequests,
      occupantRegistration: {
        expectedCount: record.guestCount,
        registeredCount: record._count.occupants,
        complete: record._count.occupants === record.guestCount,
      },
      pricing: {
        chargedEntranceGuestCount: record.chargedEntranceGuestCount,
        packageSubtotal: record.packageSubtotal.toFixed(2),
        entranceSubtotal: record.entranceSubtotal.toFixed(2),
        totalAmount: record.totalAmount.toFixed(2),
      },
      paymentSummary: toPaymentSummaryResponse(paymentSummary),
      deposit: {
        percentage: record.depositPercentage,
        requiredAmount: record.requiredDepositAmount.toFixed(2),
        paymentDeadline: record.paymentDeadline?.toISOString() ?? null,
        satisfied: paymentSummary.netPaidAmount.greaterThanOrEqualTo(
          record.requiredDepositAmount,
        ),
      },
      createdAt: record.createdAt.toISOString(),
    };
  }

  private numberOfNights(
    packageType: PackageType,
    startDate: Date,
    endDate: Date,
  ): number {
    if (packageType === PackageType.DAY_TOUR) return 0;
    return Math.round((endDate.getTime() - startDate.getTime()) / 86_400_000);
  }

  private generateBookingReference(): string {
    return `MUNI-${randomBytes(8).toString('hex').toUpperCase()}`;
  }

  private toDatabaseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private addDays(value: Date, days: number): Date {
    const result = new Date(value);
    result.setUTCDate(result.getUTCDate() + days);
    return result;
  }

  private toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}
