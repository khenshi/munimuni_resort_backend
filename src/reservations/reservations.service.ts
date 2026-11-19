import {
  PackageRateResolver,
  PricingEntry,
  RateSource,
} from '../packages/package-rate-resolver';
import { pricingBreakdownSchema } from './booking-payment-snapshot';
import { bookingFinancialSelect } from '../payments/payment-summary';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  blockingUnitAssignmentsWhere,
  findOverdueOccupiedUnits,
} from './unit-occupancy';
import { toStaySchedule } from './stay-schedule';
import {
  BadRequestException,
  ConflictException,
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import {
  AccommodationUnitStatus,
  BookingDateBlockStatus,
  BookingExtraEffect,
  BookingExtraPricingMode,
  BookingExtraStatus,
  PackagePricingMode,
  PackageStatus,
  PackageType,
  ReservationStatus,
} from '../generated/prisma/enums';
import { lockBookingDateBlocks } from '../booking-date-blocks/booking-date-blocks.constants';
import { PrismaService } from '../prisma/prisma.service';
import { GuestProfilesService } from '../guests/guest-profiles.service';
import { SettingsService } from '../settings/settings.service';
import { PricingVoucher, VouchersService } from '../vouchers/vouchers.service';
import {
  VoucherAudience,
  VoucherRedemptionsService,
} from '../vouchers/voucher-redemptions.service';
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
import {
  BookingPaymentSnapshot,
  bookingPaymentSnapshotSchema,
  voucherEvidenceSchema,
  snapshotStayTimes,
} from './booking-payment-snapshot';

const BLOCKING_STATUSES = [
  ReservationStatus.CONFIRMED,
  ReservationStatus.CHECKED_IN,
  ReservationStatus.CHECKED_OUT,
];
const reservationPackageSelect = {
  id: true,
  status: true,
  name: true,
  slug: true,
  type: true,
  pricingMode: true,
  basePrice: true,
  additionalGuestPrice: true,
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
  bookingType: true,
  status: true,
  packageId: true,
  packageName: true,
  packageType: true,
  pricingMode: true,
  startDate: true,
  endDate: true,
  guestCount: true,
  bookingVersion: true,
  changes: {
    where: { status: { in: ['PENDING', 'AWAITING_CONTACT'] } },
    select: { status: true },
  },
  contactFirstName: true,
  contactLastName: true,
  contactEmail: true,
  contactPhone: true,
  specialRequests: true,
  packageBasePrice: true,
  additionalGuestPrice: true,
  entrancePricePerGuest: true,
  includedGuests: true,
  chargedEntranceGuestCount: true,
  chargedAdditionalGuestCount: true,
  pricingBreakdown: true,
  packageSubtotal: true,
  entranceSubtotal: true,
  additionalGuestSubtotal: true,
  extrasSubtotal: true,
  discountAmount: true,
  voucherSnapshot: true,
  ...bookingFinancialSelect,
  totalAmount: true,
  paymentOption: true,
  depositPercentage: true,
  requiredDepositAmount: true,
  checkedInAt: true,
  checkedOutAt: true,
  checkInTime: true,
  checkOutTime: true,
  inclusions: {
    select: { text: true },
    orderBy: { position: 'asc' as const },
  },
  extras: {
    select: {
      bookingExtraId: true,
      name: true,
      pricingMode: true,
      unitPrice: true,
      quantity: true,
      subtotal: true,
      effect: true,
      earlyCheckInTime: true,
    },
    orderBy: { position: 'asc' as const },
  },
  additionalCharges: { select: { subtotal: true } },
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
    private readonly vouchers: VouchersService,
    private readonly voucherRedemptions: VoucherRedemptionsService,
    @Optional() private readonly notifications?: NotificationPublisherService,
    @Optional()
    private readonly rates: PackageRateResolver = new PackageRateResolver(),
  ) {}

  // Called inside the submission transaction. Reuse the authoritative booking
  // rules without creating a reservation, guest profile, or verified payment.
  async preparePaymentRequest(
    transaction: Prisma.TransactionClient,
    dto: Omit<CreatePublicReservationDto, 'email'> & {
      email?: string | null;
      paymentOption?: 'FULL' | 'DOWNPAYMENT';
    },
    saved?: BookingPaymentSnapshot,
    options?: {
      deferAccommodationAvailability?: boolean;
      voucherAudience?: VoucherAudience;
    },
  ): Promise<{
    snapshot: BookingPaymentSnapshot;
    available: boolean;
    checkoutHoldMinutes: number;
  }> {
    await this.expireStaleCheckoutHolds(transaction);
    let packageRecord = await transaction.package.findFirst({
      where: { id: dto.packageId },
      select: reservationPackageSelect,
    });
    if (!packageRecord) throw new NotFoundException('Package not found');
    if (saved?.package.id === packageRecord.id)
      packageRecord = {
        ...packageRecord,
        type: saved.package.type,
        pricingMode: saved.package.pricingMode,
      };
    const { startDate, endDate } = this.resolveDates(packageRecord, dto);
    if (!saved)
      await this.lockAvailability(transaction, packageRecord, startDate);
    else await lockBookingDateBlocks(transaction);
    const settings = await this.settings.get(transaction);
    const downpaymentPercentage =
      settings.reservationDownpaymentPercentage ?? 50;
    const availability = await this.calculateAvailability(
      transaction,
      packageRecord,
      startDate,
      endDate,
      dto.guestCount,
      settings.dayTourDailyCapacity,
      !options?.deferAccommodationAvailability,
    );
    const pricing = await this.calculatePricing(
      transaction,
      packageRecord,
      startDate,
      endDate,
      dto.guestCount,
      dto.selectedExtras,
      saved,
      dto.voucherCode,
      options?.voucherAudience ?? 'STAFF',
    );
    const snapshot = bookingPaymentSnapshotSchema.parse({
      version: 6,
      schedule:
        packageRecord.type === PackageType.OVERNIGHT
          ? {
              checkInTime:
                pricing.extras.find(
                  (extra) => extra.effect === BookingExtraEffect.EARLY_CHECK_IN,
                )?.earlyCheckInTime ?? settings.overnightCheckInTime,
              checkOutTime: settings.overnightCheckOutTime,
            }
          : {
              checkInTime: settings.dayTourCheckInTime,
              checkOutTime: settings.dayTourCheckOutTime,
            },
      package: {
        id: packageRecord.id,
        name: packageRecord.name,
        type: packageRecord.type,
        pricingMode: packageRecord.pricingMode,
        basePrice: pricing.packageBasePrice?.toFixed(2) ?? null,
        additionalGuestPrice: pricing.additionalGuestPrice?.toFixed(2) ?? null,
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
        email: dto.email ?? null,
        phone: dto.phone,
      },
      specialRequests: dto.specialRequests ?? null,
      extras: pricing.extras,
      pricing: {
        breakdown: pricing.breakdown,
        chargedEntranceGuestCount: pricing.chargedEntranceGuestCount,
        chargedAdditionalGuestCount: pricing.chargedAdditionalGuestCount,
        packageSubtotal: pricing.packageSubtotal.toFixed(2),
        entranceSubtotal: pricing.entranceSubtotal.toFixed(2),
        additionalGuestSubtotal: pricing.additionalGuestSubtotal.toFixed(2),
        extrasSubtotal: pricing.extrasSubtotal.toFixed(2),
        voucher: pricing.voucher,
        discountAmount: pricing.discountAmount.toFixed(2),
        discountAllocations: pricing.discountAllocations,
        totalAmount: pricing.totalAmount.toFixed(2),
      },
      policy: {
        fullPaymentRequired: (dto.paymentOption ?? 'FULL') === 'FULL',
        downpaymentPercentage,
        dayTourDailyCapacity: settings.dayTourDailyCapacity,
      },
    });
    if (saved?.package.id === snapshot.package.id) {
      snapshot.package.name = saved.package.name;
      snapshot.package.inclusions = saved.package.inclusions;
      snapshot.package.accommodationRequirements =
        saved.package.accommodationRequirements;
      snapshot.package.includedGuests = saved.package.includedGuests;
      if (saved.package.additionalGuestPrice !== undefined)
        snapshot.package.additionalGuestPrice =
          saved.package.additionalGuestPrice;
      const oldEffect = saved.extras.find((extra) => extra.effect !== 'NONE');
      const newEffect = snapshot.extras.find(
        (extra) => extra.effect !== 'NONE',
      );
      if (oldEffect?.id === newEffect?.id) snapshot.schedule = saved.schedule;
    }
    return {
      snapshot,
      available:
        packageRecord.status === PackageStatus.ACTIVE && availability.available,
      checkoutHoldMinutes: settings.checkoutHoldMinutes,
    };
  }

  async expireStaleCheckoutHolds(
    transaction: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<void> {
    const stale = await transaction.checkoutHold.findMany({
      where: { status: 'ACTIVE', expiresAt: { lte: now } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const hold of stale) {
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout-hold:${hold.id}`}, 0))::text AS lock`,
      );
      const assignments = await transaction.reservationUnitAssignment.findMany({
        where: { checkoutHoldId: hold.id, blocksAvailability: true },
        select: { accommodationUnitId: true },
        orderBy: { accommodationUnitId: 'asc' },
      });
      for (const assignment of assignments)
        await this.lockUnit(transaction, assignment.accommodationUnitId);
      await transaction.reservationUnitAssignment.updateMany({
        where: { checkoutHoldId: hold.id, blocksAvailability: true },
        data: { blocksAvailability: false },
      });
      const expired = await transaction.checkoutHold.updateMany({
        where: { id: hold.id, status: 'ACTIVE', expiresAt: { lte: now } },
        data: { status: 'EXPIRED', expiredAt: now },
      });
      if (expired.count)
        await this.releaseVoucherForCheckoutHold(
          transaction,
          hold.id,
          'Checkout hold expired',
        );
    }
  }

  async selectUnitsForSnapshot(
    transaction: Prisma.TransactionClient,
    snapshot: BookingPaymentSnapshot,
    excludeReservationId?: string,
  ): Promise<string[] | null> {
    const requirements = snapshot.package.accommodationRequirements;
    if (!requirements.length) return [];
    let candidates = await transaction.accommodationUnit.findMany({
      where: {
        status: AccommodationUnitStatus.ACTIVE,
        accommodationTypeId: {
          in: requirements.map((item) => item.accommodationTypeId),
        },
      },
      select: { id: true, accommodationTypeId: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    const unitIds = candidates.map((item) => item.id).sort();
    if (unitIds.length)
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended('accommodation-unit:' || unit_id, 0))::text AS lock FROM unnest(ARRAY[${Prisma.join(unitIds)}]::text[]) AS unit_id ORDER BY unit_id`,
      );
    candidates = await transaction.accommodationUnit.findMany({
      where: {
        id: { in: candidates.map((item) => item.id) },
        status: AccommodationUnitStatus.ACTIVE,
      },
      select: { id: true, accommodationTypeId: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    const overlaps = await transaction.reservationUnitAssignment.findMany({
      where: blockingUnitAssignmentsWhere(
        candidates.map((item) => item.id),
        new Date(snapshot.stay.startDate + 'T00:00:00.000Z'),
        new Date(snapshot.stay.endDate + 'T00:00:00.000Z'),
        excludeReservationId,
      ),
      select: { accommodationUnitId: true },
    });
    const unavailable = new Set(
      overlaps.map((item) => item.accommodationUnitId),
    );
    const overdue = await findOverdueOccupiedUnits(
      transaction,
      requirements.map((item) => item.accommodationTypeId),
    );
    overdue.forEach((row) => unavailable.add(row.accommodationUnitId));
    const selected: string[] = [];
    for (const requirement of requirements) {
      const available = candidates.filter(
        (item) =>
          item.accommodationTypeId === requirement.accommodationTypeId &&
          !unavailable.has(item.id),
      );
      if (available.length < requirement.quantity) return null;
      const ids = available
        .slice(0, requirement.quantity)
        .map((item) => item.id);
      ids.forEach((unitId) => unavailable.add(unitId));
      selected.push(...ids);
    }
    return selected;
  }

  async createSnapshotReservation(
    transaction: Prisma.TransactionClient,
    snapshot: BookingPaymentSnapshot,
    bookingType: 'ADVANCE_RESERVATION' | 'WALK_IN',
    context: SessionContext,
    origin: { checkoutHoldId?: string; bookingChangeId?: string } = {},
  ) {
    if (bookingType === 'ADVANCE_RESERVATION' && !snapshot.contact.email)
      throw new ConflictException(
        'Advance reservations require a contact email',
      );
    if (bookingType === 'WALK_IN' && !snapshot.policy.fullPaymentRequired)
      throw new ConflictException('Walk-ins require full payment');
    const profile = await this.guestProfiles.findOrCreateForBooking(
      transaction,
      snapshot.contact,
      context,
    );
    const created = await transaction.reservation.create({
      data: {
        bookingReference: this.generateBookingReference(),
        guestProfileId: profile.id,
        bookingType,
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
        additionalGuestPrice: snapshot.package.additionalGuestPrice ?? null,
        entrancePricePerGuest: snapshot.package.entrancePricePerGuest,
        includedGuests: snapshot.package.includedGuests,
        chargedEntranceGuestCount: snapshot.pricing.chargedEntranceGuestCount,
        chargedAdditionalGuestCount:
          snapshot.pricing.chargedAdditionalGuestCount ?? 0,
        pricingBreakdown: snapshot.pricing.breakdown ?? Prisma.DbNull,
        packageSubtotal: snapshot.pricing.packageSubtotal,
        entranceSubtotal: snapshot.pricing.entranceSubtotal,
        additionalGuestSubtotal:
          snapshot.pricing.additionalGuestSubtotal ?? '0.00',
        extrasSubtotal: snapshot.pricing.extrasSubtotal,
        discountAmount: snapshot.pricing.discountAmount ?? '0.00',
        voucherSnapshot: snapshot.pricing.voucher
          ? {
              ...snapshot.pricing.voucher,
              discountAmount: snapshot.pricing.discountAmount ?? '0.00',
              discountAllocations: snapshot.pricing.discountAllocations ?? [],
            }
          : Prisma.DbNull,
        totalAmount: snapshot.pricing.totalAmount,
        paymentOption: snapshot.policy.fullPaymentRequired
          ? 'FULL'
          : 'DOWNPAYMENT',
        depositPercentage: snapshot.policy.fullPaymentRequired
          ? 100
          : (snapshot.policy.downpaymentPercentage ?? 50),
        requiredDepositAmount: snapshot.policy.fullPaymentRequired
          ? snapshot.pricing.totalAmount
          : new Prisma.Decimal(snapshot.pricing.totalAmount)
              .mul(snapshot.policy.downpaymentPercentage ?? 50)
              .div(100)
              .toDecimalPlaces(2),
        ...snapshotStayTimes(snapshot),
        inclusions: { create: snapshot.package.inclusions },
        extras: {
          create: snapshot.extras.map((extra, position) => ({
            bookingExtraId: extra.id,
            name: extra.name,
            pricingMode: extra.pricingMode,
            unitPrice: extra.unitPrice,
            quantity: extra.quantity,
            subtotal: extra.subtotal,
            effect: extra.effect,
            earlyCheckInTime: extra.earlyCheckInTime,
            position,
          })),
        },
        accommodationRequirements: {
          create: snapshot.package.accommodationRequirements,
        },
      },
      select: {
        id: true,
        bookingReference: true,
        accommodationRequirements: {
          select: { id: true, accommodationTypeId: true },
        },
      },
    });
    await this.consumeVoucherForReservation(
      transaction,
      snapshot,
      created.id,
      origin,
    );
    await transaction.bookingRevision.create({
      data: {
        reservationId: created.id,
        version: 0,
        source: 'INITIAL',
        reason: 'Initial booking snapshot',
        before: snapshot,
        after: snapshot,
      },
    });
    return created;
  }

  async createFromReviewedPayment(
    transaction: Prisma.TransactionClient,
    requestId: string,
    snapshot: BookingPaymentSnapshot,
    actor: AccessTokenPayload,
    context: SessionContext,
    checkoutHoldId?: string,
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
    const overdue = await findOverdueOccupiedUnits(
      transaction,
      requirements.map((item) => item.accommodationTypeId),
    );
    if (
      overdue.some((row) =>
        holds.some(
          (hold) => hold.accommodationUnitId === row.accommodationUnitId,
        ),
      )
    ) {
      throw new ConflictException(
        'A held unit is still occupied by an overdue stay',
      );
    }
    const record = await this.createSnapshotReservation(
      transaction,
      snapshot,
      'ADVANCE_RESERVATION',
      context,
      { checkoutHoldId },
    );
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
    // The review service queues confirmation after recording the initial payment
    // in this transaction, so the email can snapshot the real ledger balance.
    return { id: record.id, bookingReference: record.bookingReference };
  }

  async createFromCheckoutHold(
    transaction: Prisma.TransactionClient,
    holdId: string,
    snapshot: BookingPaymentSnapshot,
    actor: AccessTokenPayload,
    context: SessionContext,
  ): Promise<{ id: string; bookingReference: string }> {
    const holds = await this.lockCheckoutHoldHolds(
      transaction,
      holdId,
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
        'The staff checkout hold no longer has valid accommodation units',
      );
    }
    const overdue = await findOverdueOccupiedUnits(
      transaction,
      requirements.map((item) => item.accommodationTypeId),
    );
    if (
      overdue.some((row) =>
        holds.some(
          (hold) => hold.accommodationUnitId === row.accommodationUnitId,
        ),
      )
    ) {
      throw new ConflictException(
        'A held unit is still occupied by an overdue stay',
      );
    }
    const record = await this.createSnapshotReservation(
      transaction,
      snapshot,
      'ADVANCE_RESERVATION',
      context,
      { checkoutHoldId: holdId },
    );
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
      await transaction.reservationUnitAssignment.update({
        where: { id: hold.id },
        data: {
          checkoutHoldId: null,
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
          checkoutHoldId: holdId,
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
    // The staff checkout service queues confirmation after its payment is saved.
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
    const request = await transaction.bookingPaymentRequest.findUnique({
      where: { id: requestId },
      select: { checkoutHoldId: true },
    });
    if (request)
      await this.releaseVoucherForCheckoutHold(
        transaction,
        request.checkoutHoldId,
        'Payment request rejected',
      );
  }

  async replacePaymentRequestAssignments(
    transaction: Prisma.TransactionClient,
    requestId: string,
    snapshot: BookingPaymentSnapshot,
    dto: {
      assignments: Array<{ accommodationTypeId: string; unitIds: string[] }>;
    },
  ): Promise<{ beforeUnitIds: string[]; afterUnitIds: string[] }> {
    const requirements = snapshot.package.accommodationRequirements;
    const requested = dto.assignments.flatMap(
      ({ accommodationTypeId, unitIds }) =>
        unitIds.map((unitId) => ({ accommodationTypeId, unitId })),
    );
    const requirementByType = new Map(
      requirements.map((requirement) => [
        requirement.accommodationTypeId,
        requirement,
      ]),
    );
    if (
      dto.assignments.length !== requirements.length ||
      dto.assignments.some(
        ({ accommodationTypeId, unitIds }) =>
          !requirementByType.has(accommodationTypeId) ||
          unitIds.length !==
            requirementByType.get(accommodationTypeId)!.quantity,
      )
    ) {
      throw new BadRequestException(
        'Assignments must match every saved accommodation requirement exactly',
      );
    }
    const requestedUnitIds = requested.map(({ unitId }) => unitId);
    if (new Set(requestedUnitIds).size !== requestedUnitIds.length) {
      throw new BadRequestException(
        'Every accommodation unit may be assigned only once',
      );
    }

    await this.lockAvailability(
      transaction,
      {
        type: snapshot.package.type,
        requirements: requirements.map((item) => ({
          accommodationType: { id: item.accommodationTypeId },
        })),
      },
      this.toDatabaseDate(snapshot.stay.startDate),
    );
    const previous = await transaction.reservationUnitAssignment.findMany({
      where: { bookingPaymentRequestId: requestId },
      select: { id: true, accommodationUnitId: true, blocksAvailability: true },
    });
    const lockIds = [
      ...new Set([
        ...previous.map((assignment) => assignment.accommodationUnitId),
        ...requestedUnitIds,
      ]),
    ].sort();
    for (const unitId of lockIds) await this.lockUnit(transaction, unitId);

    const units = await transaction.accommodationUnit.findMany({
      where: { id: { in: requestedUnitIds } },
      select: { id: true, code: true, accommodationTypeId: true, status: true },
    });
    if (units.length !== requestedUnitIds.length) {
      throw new BadRequestException(
        'Every assigned accommodation unit must exist',
      );
    }
    for (const assignment of requested) {
      const unit = units.find(({ id }) => id === assignment.unitId);
      if (!unit || unit.status !== AccommodationUnitStatus.ACTIVE) {
        throw new BadRequestException(
          'Every assigned accommodation unit must be active',
        );
      }
      if (unit.accommodationTypeId !== assignment.accommodationTypeId) {
        throw new BadRequestException(
          `Unit ${unit.code} does not match its accommodation requirement`,
        );
      }
    }
    const overlap = await transaction.reservationUnitAssignment.findFirst({
      where: {
        ...blockingUnitAssignmentsWhere(
          requestedUnitIds,
          this.toDatabaseDate(snapshot.stay.startDate),
          this.toDatabaseDate(snapshot.stay.endDate),
        ),
        NOT: { bookingPaymentRequestId: requestId },
      },
      select: { accommodationUnit: { select: { code: true } } },
    });
    if (overlap) {
      throw new ConflictException(
        `Unit ${overlap.accommodationUnit.code} is already assigned for overlapping dates`,
      );
    }
    const overdue = await findOverdueOccupiedUnits(
      transaction,
      requirements.map((item) => item.accommodationTypeId),
    );
    if (
      overdue.some((row) => requestedUnitIds.includes(row.accommodationUnitId))
    ) {
      throw new ConflictException(
        'An accommodation unit is still occupied by an overdue stay',
      );
    }

    const requestedSet = new Set(requestedUnitIds);
    const activePrevious = previous
      .filter((assignment) => assignment.blocksAvailability)
      .map((assignment) => assignment.accommodationUnitId);
    const removedIds = activePrevious.filter(
      (unitId) => !requestedSet.has(unitId),
    );
    if (removedIds.length > 0) {
      await transaction.reservationUnitAssignment.updateMany({
        where: {
          bookingPaymentRequestId: requestId,
          accommodationUnitId: { in: removedIds },
          blocksAvailability: true,
        },
        data: { blocksAvailability: false },
      });
    }
    const existingByUnit = new Map(
      previous.map((assignment) => [
        assignment.accommodationUnitId,
        assignment,
      ]),
    );
    for (const assignment of requested) {
      const existing = existingByUnit.get(assignment.unitId);
      if (existing) {
        await transaction.reservationUnitAssignment.update({
          where: { id: existing.id },
          data: {
            startDate: this.toDatabaseDate(snapshot.stay.startDate),
            endDate: this.toDatabaseDate(snapshot.stay.endDate),
            blocksAvailability: true,
          },
        });
      } else {
        await transaction.reservationUnitAssignment.create({
          data: {
            bookingPaymentRequestId: requestId,
            accommodationUnitId: assignment.unitId,
            startDate: this.toDatabaseDate(snapshot.stay.startDate),
            endDate: this.toDatabaseDate(snapshot.stay.endDate),
            blocksAvailability: true,
          },
        });
      }
    }
    return {
      beforeUnitIds: activePrevious.sort(),
      afterUnitIds: [...requestedSet].sort(),
    };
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
    await this.assertDatesNotBlocked(
      transaction,
      this.toDatabaseDate(snapshot.stay.startDate),
      this.toDatabaseDate(snapshot.stay.endDate),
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
        accommodationUnitId: true,
        blocksAvailability: true,
        startDate: true,
        endDate: true,
        accommodationUnit: {
          select: { accommodationTypeId: true, status: true },
        },
      },
    });
  }

  private async lockCheckoutHoldHolds(
    transaction: Prisma.TransactionClient,
    holdId: string,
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
    await this.assertDatesNotBlocked(
      transaction,
      this.toDatabaseDate(snapshot.stay.startDate),
      this.toDatabaseDate(snapshot.stay.endDate),
    );
    const holds = await transaction.reservationUnitAssignment.findMany({
      where: { checkoutHoldId: holdId },
      select: { id: true, accommodationUnitId: true },
    });
    for (const unitId of holds.map((hold) => hold.accommodationUnitId).sort()) {
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${unitId}`}, 0))::text AS lock`,
      );
    }
    return transaction.reservationUnitAssignment.findMany({
      where: { checkoutHoldId: holdId },
      select: {
        id: true,
        accommodationUnitId: true,
        blocksAvailability: true,
        startDate: true,
        endDate: true,
        accommodationUnit: {
          select: { accommodationTypeId: true, status: true },
        },
      },
    });
  }

  private async lockUnit(
    transaction: Prisma.TransactionClient,
    unitId: string,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${unitId}`}, 0))::text AS lock`,
    );
  }

  private async assertDatesNotBlocked(
    transaction: Prisma.TransactionClient,
    startDate: Date,
    endDate: Date,
  ): Promise<void> {
    const block = await transaction.bookingDateBlock.findFirst({
      where: {
        status: BookingDateBlockStatus.ACTIVE,
        startDate: { lt: endDate },
        endDate: { gt: startDate },
      },
      select: { id: true },
    });
    if (block)
      throw new ConflictException(
        'The selected dates are blocked for new bookings',
      );
  }

  async checkPackageAvailability(
    slug: string,
    query: CheckPackageAvailabilityQueryDto,
  ): Promise<PackageAvailabilityResponseDto> {
    return this.prisma.$transaction(
      async (transaction) => {
        await this.expireStaleCheckoutHolds(transaction);
        const packageRecord = await transaction.package.findFirst({
          where: { slug, status: PackageStatus.ACTIVE },
          select: reservationPackageSelect,
        });
        if (!packageRecord) throw new NotFoundException('Package not found');

        const { startDate, endDate } = this.resolveDates(packageRecord, query);
        const settings = await this.settings.get(transaction);
        return this.calculateAvailability(
          transaction,
          packageRecord,
          startDate,
          endDate,
          query.guestCount,
          settings.dayTourDailyCapacity,
        );
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
  }

  async quotePublic(
    dto: QuotePublicReservationDto,
  ): Promise<PublicReservationQuoteResponseDto> {
    return this.prisma.$transaction(
      async (transaction) => {
        await this.expireStaleCheckoutHolds(transaction);
        const packageRecord = await transaction.package.findFirst({
          where: { id: dto.packageId, status: PackageStatus.ACTIVE },
          select: reservationPackageSelect,
        });
        if (!packageRecord) throw new NotFoundException('Package not found');

        const { startDate, endDate } = this.resolveDates(packageRecord, dto);
        const settings = await this.settings.get(transaction);
        const downpaymentPercentage =
          settings.reservationDownpaymentPercentage ?? 50;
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
          dto.selectedExtras,
          undefined,
          dto.voucherCode,
          'PUBLIC',
        );

        return {
          package: {
            id: packageRecord.id,
            name: packageRecord.name,
            type: packageRecord.type,
            pricingMode: packageRecord.pricingMode,
            additionalGuestPrice:
              packageRecord.additionalGuestPrice?.toFixed(2) ?? null,
            includedGuests: packageRecord.includedGuests,
            maxGuests: packageRecord.maxGuests,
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
            bookingDateBlock: availability.bookingDateBlock,
            dayTourCapacity: availability.dayTourCapacity,
            accommodationCapacity: availability.accommodationCapacity,
          },
          pricing: {
            basePricePerNight:
              packageRecord.type === PackageType.OVERNIGHT
                ? (pricing.packageBasePrice?.toFixed(2) ?? null)
                : null,
            breakdown: pricing.breakdown,
            chargedEntranceGuestCount: pricing.chargedEntranceGuestCount,
            chargedAdditionalGuestCount: pricing.chargedAdditionalGuestCount,
            packageSubtotal: pricing.packageSubtotal.toFixed(2),
            entranceSubtotal: pricing.entranceSubtotal.toFixed(2),
            additionalGuestSubtotal: pricing.additionalGuestSubtotal.toFixed(2),
            extrasSubtotal: pricing.extrasSubtotal.toFixed(2),
            voucher: pricing.voucher,
            discountAmount: pricing.discountAmount.toFixed(2),
            discountAllocations: pricing.discountAllocations,
            totalAmount: pricing.totalAmount.toFixed(2),
          },
          extras: pricing.extras,
          schedule: toStaySchedule(
            packageRecord.type,
            this.toDateString(startDate),
            this.toDateString(endDate),
            packageRecord.type === PackageType.OVERNIGHT
              ? {
                  checkInTime:
                    pricing.extras.find(
                      (extra) =>
                        extra.effect === BookingExtraEffect.EARLY_CHECK_IN,
                    )?.earlyCheckInTime ?? settings.overnightCheckInTime,
                  checkOutTime: settings.overnightCheckOutTime,
                }
              : {
                  checkInTime: settings.dayTourCheckInTime,
                  checkOutTime: settings.dayTourCheckOutTime,
                },
          ),
          payment: {
            fullPaymentRequired: false,
            downpaymentPercentage,
            fullAmount: pricing.totalAmount.toFixed(2),
            requiredAmount: new Prisma.Decimal(pricing.totalAmount)
              .mul(downpaymentPercentage)
              .div(100)
              .toDecimalPlaces(2)
              .toFixed(2),
          },
        };
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
  }

  async lookupPublic(
    dto: LookupPublicReservationDto,
  ): Promise<PublicReservationResponseDto> {
    const record = await this.prisma.reservation.findFirst({
      where: {
        bookingReference: dto.bookingReference,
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
    await lockBookingDateBlocks(transaction);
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
    checkAccommodation = true,
  ): Promise<PackageAvailabilityResponseDto> {
    const bookingDateBlock = await database.bookingDateBlock.findFirst({
      where: {
        status: BookingDateBlockStatus.ACTIVE,
        startDate: { lt: endDate },
        endDate: { gt: startDate },
      },
      select: { startDate: true, endDate: true },
    });
    if (packageRecord.type === PackageType.DAY_TOUR) {
      return this.checkDayTourAvailability(
        database,
        packageRecord,
        startDate,
        endDate,
        guestCount,
        dayTourDailyCapacity,
        checkAccommodation,
        bookingDateBlock,
      );
    }
    return this.checkOvernightAvailability(
      database,
      packageRecord,
      startDate,
      endDate,
      guestCount,
      checkAccommodation,
      bookingDateBlock,
    );
  }

  private async checkDayTourAvailability(
    database: ReservationDatabase,
    packageRecord: ReservationPackage,
    startDate: Date,
    endDate: Date,
    guestCount: number,
    dayTourDailyCapacity: number,
    checkAccommodation: boolean,
    bookingDateBlock: { startDate: Date; endDate: Date } | null,
  ): Promise<PackageAvailabilityResponseDto> {
    const totals = await database.reservation.aggregate({
      where: {
        packageType: PackageType.DAY_TOUR,
        startDate,
        status: { in: BLOCKING_STATUSES },
      },
      _sum: { guestCount: true },
    });
    const reviewHolds = await database.bookingPaymentRequest.findMany({
      where: {
        status: 'PENDING_REVIEW',
        checkoutHold: {
          packageType: PackageType.DAY_TOUR,
          startDate,
        },
      },
      select: { checkoutHold: { select: { guestCount: true } } },
    });
    const checkoutHolds = await database.checkoutHold.aggregate({
      where: {
        packageType: PackageType.DAY_TOUR,
        startDate,
        status: 'ACTIVE',
        expiresAt: { gt: new Date() },
      },
      _sum: { guestCount: true },
    });
    const reserved =
      (totals._sum.guestCount ?? 0) +
      reviewHolds.reduce(
        (total, request) => total + request.checkoutHold.guestCount,
        0,
      ) +
      (checkoutHolds._sum.guestCount ?? 0);
    const remaining = Math.max(dayTourDailyCapacity - reserved, 0);
    const accommodationCapacity = checkAccommodation
      ? await this.accommodationCapacity(
          database,
          packageRecord,
          startDate,
          endDate,
        )
      : [];
    const unavailableReasons: Array<
      | 'DAY_TOUR_CAPACITY_EXCEEDED'
      | 'ACCOMMODATION_UNAVAILABLE'
      | 'BOOKING_DATE_BLOCKED'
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
    if (bookingDateBlock) unavailableReasons.push('BOOKING_DATE_BLOCKED');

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
      bookingDateBlock: bookingDateBlock
        ? {
            startDate: this.toDateString(bookingDateBlock.startDate),
            endDate: this.toDateString(bookingDateBlock.endDate),
          }
        : null,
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
    checkAccommodation: boolean,
    bookingDateBlock: { startDate: Date; endDate: Date } | null,
  ): Promise<PackageAvailabilityResponseDto> {
    const accommodationCapacity = checkAccommodation
      ? await this.accommodationCapacity(
          database,
          packageRecord,
          startDate,
          endDate,
        )
      : [];
    const unavailableReasons: Array<
      | 'GUEST_LIMIT_EXCEEDED'
      | 'ACCOMMODATION_UNAVAILABLE'
      | 'BOOKING_DATE_BLOCKED'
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
    if (bookingDateBlock) unavailableReasons.push('BOOKING_DATE_BLOCKED');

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
      bookingDateBlock: bookingDateBlock
        ? {
            startDate: this.toDateString(bookingDateBlock.startDate),
            endDate: this.toDateString(bookingDateBlock.endDate),
          }
        : null,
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
          unitAssignments: { some: { blocksAvailability: true } },
        },
        _sum: { quantity: true },
      });
    const reviewHolds = await database.reservationUnitAssignment.findMany({
      where: {
        blocksAvailability: true,
        startDate: { lt: endDate },
        endDate: { gt: startDate },
        OR: [
          { bookingPaymentRequest: { status: 'PENDING_REVIEW' } },
          {
            checkoutHold: {
              status: 'ACTIVE',
              expiresAt: { gt: new Date() },
            },
          },
        ],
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
    const overdue = await findOverdueOccupiedUnits(
      database,
      packageRecord.requirements.map(
        ({ accommodationType }) => accommodationType.id,
      ),
    );
    return packageRecord.requirements.map(({ accommodationType, quantity }) => {
      const overdueUnits = overdue.filter(
        (row) =>
          row.accommodationUnit.status === 'ACTIVE' &&
          row.accommodationUnit.accommodationTypeId === accommodationType.id &&
          !(
            row.reservation.startDate < endDate &&
            row.reservation.endDate > startDate
          ),
      ).length;
      const reservedUnits =
        overdueUnits +
        (requirementTotals.find(
          ({ accommodationTypeId }) =>
            accommodationTypeId === accommodationType.id,
        )?._sum.quantity ?? 0);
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

  async reserveVoucherForHold(
    transaction: Prisma.TransactionClient,
    snapshot: BookingPaymentSnapshot,
    checkoutHoldId: string,
    audience: VoucherAudience = 'STAFF',
  ): Promise<void> {
    const voucherId = snapshot.pricing.voucher?.id;
    if (voucherId)
      await this.voucherRedemptions.reserve(
        transaction,
        voucherId,
        checkoutHoldId,
        audience,
      );
  }

  async consumeVoucherForReservation(
    transaction: Prisma.TransactionClient,
    snapshot: BookingPaymentSnapshot,
    reservationId: string,
    origin: { checkoutHoldId?: string; bookingChangeId?: string } = {},
  ): Promise<void> {
    const voucherId = snapshot.pricing.voucher?.id;
    if (voucherId)
      await this.voucherRedemptions.consume(
        transaction,
        voucherId,
        reservationId,
        origin,
      );
  }

  async releaseVoucherForCheckoutHold(
    transaction: Prisma.TransactionClient,
    checkoutHoldId: string,
    reason: string,
  ): Promise<void> {
    await this.voucherRedemptions.releaseForCheckoutHolds(
      transaction,
      [checkoutHoldId],
      reason,
    );
  }

  private async calculatePricing(
    database: ReservationDatabase,
    packageRecord: ReservationPackage,
    startDate: Date,
    endDate: Date,
    guestCount: number,
    selectedExtras: Array<{ extraId: string; quantity?: number }> = [],
    saved?: BookingPaymentSnapshot,
    voucherCode?: string | null,
    voucherAudience: VoucherAudience = 'STAFF',
  ): Promise<{
    breakdown: PricingEntry[];
    packageBasePrice: Prisma.Decimal | null;
    additionalGuestPrice: Prisma.Decimal | null;
    entrancePricePerGuest: Prisma.Decimal | null;
    chargedEntranceGuestCount: number;
    chargedAdditionalGuestCount: number;
    packageSubtotal: Prisma.Decimal;
    entranceSubtotal: Prisma.Decimal;
    additionalGuestSubtotal: Prisma.Decimal;
    extrasSubtotal: Prisma.Decimal;
    voucher: ReturnType<VouchersService['pricingSnapshot']> | null;
    discountAmount: Prisma.Decimal;
    discountAllocations: Array<{
      type: 'PACKAGE' | 'ENTRANCE' | 'EXTRA';
      lineId: string;
      date: string | null;
      eligibleAmount: string;
      discountAmount: string;
    }>;
    totalAmount: Prisma.Decimal;
    extras: Array<{
      id: string;
      name: string;
      pricingMode: BookingExtraPricingMode;
      unitPrice: string;
      quantity: number;
      subtotal: string;
      effect: BookingExtraEffect;
      earlyCheckInTime: string | null;
    }>;
  }> {
    const zero = new Prisma.Decimal(0);
    if (saved?.package.id === packageRecord.id)
      packageRecord = {
        ...packageRecord,
        includedGuests: saved.package.includedGuests,
        additionalGuestPrice:
          saved.package.additionalGuestPrice === undefined
            ? packageRecord.additionalGuestPrice
            : saved.package.additionalGuestPrice === null
              ? null
              : new Prisma.Decimal(saved.package.additionalGuestPrice),
      };
    const extraIds = selectedExtras.map(({ extraId }) => extraId);
    if (new Set(extraIds).size !== extraIds.length) {
      throw new BadRequestException(
        'Each booking extra may be selected only once',
      );
    }
    const catalog = extraIds.length
      ? (
          await database.bookingExtra.findMany({
            where: { id: { in: extraIds } },
            include: {
              applicablePackageTypes: { select: { packageType: true } },
            },
          })
        ).map((extra) => ({
          ...extra,
          applicablePackageTypes: extra.applicablePackageTypes.map(
            ({ packageType }) => packageType,
          ),
        }))
      : [];
    if (catalog.length !== extraIds.length) {
      throw new BadRequestException('Every selected booking extra must exist');
    }
    const numberOfNights = this.numberOfNights(
      packageRecord.type,
      startDate,
      endDate,
    );
    const extras = selectedExtras.map((selection) => {
      let extra = catalog.find(({ id }) => id === selection.extraId)!;
      const prior = saved?.extras.find((item) => item.id === extra.id);
      if (prior)
        extra = {
          ...extra,
          name: prior.name,
          pricingMode: prior.pricingMode,
          effect: prior.effect,
          earlyCheckInTime: prior.earlyCheckInTime,
        };
      if (
        (!prior && extra.status !== BookingExtraStatus.ACTIVE) ||
        ((!prior || saved?.package.id !== packageRecord.id) &&
          !extra.applicablePackageTypes.includes(packageRecord.type))
      ) {
        throw new ConflictException(
          'Selected booking extra is inactive or not applicable',
        );
      }
      const isQuantity =
        extra.pricingMode === BookingExtraPricingMode.PER_QUANTITY;
      if (isQuantity !== (selection.quantity !== undefined)) {
        throw new BadRequestException(
          isQuantity
            ? 'Per-quantity extras require a quantity'
            : 'Quantity is allowed only for per-quantity extras',
        );
      }
      if (
        selection.quantity !== undefined &&
        (!prior || selection.quantity > prior.quantity) &&
        (extra.maxQuantity === null || selection.quantity > extra.maxQuantity)
      ) {
        throw new BadRequestException(
          'Selected booking extra quantity exceeds its maximum',
        );
      }
      const quantity =
        extra.pricingMode === BookingExtraPricingMode.PER_GUEST
          ? guestCount
          : extra.pricingMode === BookingExtraPricingMode.PER_NIGHT
            ? numberOfNights
            : (selection.quantity ?? 1);
      const unitPrice = prior
        ? new Prisma.Decimal(prior.unitPrice)
        : extra.price;
      const subtotal = unitPrice.mul(quantity);
      return {
        id: extra.id,
        name: extra.name,
        pricingMode: extra.pricingMode,
        unitPrice: unitPrice.toFixed(2),
        quantity,
        subtotal: subtotal.toFixed(2),
        effect: extra.effect,
        earlyCheckInTime: extra.earlyCheckInTime,
      };
    });
    if (
      extras.filter(({ effect }) => effect !== BookingExtraEffect.NONE).length >
      1
    ) {
      throw new BadRequestException(
        'Only one schedule-changing extra may be selected',
      );
    }
    const extrasSubtotal = extras.reduce(
      (total, extra) => total.add(extra.subtotal),
      zero,
    );
    const samePackage = saved?.package.id === packageRecord.id;
    const savedEntries = samePackage ? (saved?.pricing.breakdown ?? []) : [];
    const dates: Date[] = [];
    for (
      let day = new Date(startDate);
      day < endDate;
      day = new Date(day.getTime() + 86_400_000)
    )
      dates.push(day);
    const overnight = packageRecord.type === PackageType.OVERNIGHT;
    const perGuest =
      packageRecord.pricingMode === PackagePricingMode.PER_PERSON;
    const chargedEntranceGuestCount = overnight
      ? 0
      : perGuest
        ? guestCount
        : Math.max(guestCount - (packageRecord.includedGuests ?? 0), 0);
    const chargedAdditionalGuestCount = overnight
      ? Math.max(guestCount - (packageRecord.includedGuests ?? 0), 0)
      : perGuest
        ? 0
        : chargedEntranceGuestCount;
    const sources: Array<{
      package: RateSource;
      unit: 'PER_NIGHT' | 'PER_PACKAGE' | 'PER_GUEST';
      dates: Date[];
      quantity: number;
      chargeType?: 'PACKAGE' | 'ENTRANCE' | 'ADDITIONAL_GUEST';
    }> = [];
    if (overnight)
      sources.push({
        package: packageRecord,
        unit: 'PER_NIGHT',
        dates,
        quantity: 1,
        chargeType: 'PACKAGE',
      });
    else if (perGuest)
      sources.push({
        package: packageRecord,
        unit: 'PER_GUEST',
        dates: [startDate],
        quantity: guestCount,
        chargeType: 'ENTRANCE',
      });
    else {
      sources.push({
        package: packageRecord,
        unit: 'PER_PACKAGE',
        dates: [startDate],
        quantity: 1,
        chargeType: 'PACKAGE',
      });
      if (chargedEntranceGuestCount) {
        const basic = packageRecord.additionalGuestPrice
          ? []
          : await database.package.findMany({
              where: {
                type: PackageType.DAY_TOUR,
                pricingMode: PackagePricingMode.PER_PERSON,
                status: PackageStatus.ACTIVE,
              },
              select: { id: true, name: true, basePrice: true },
              take: 2,
            });
        if (!packageRecord.additionalGuestPrice && basic.length !== 1)
          throw new ConflictException(
            'Exactly one active Basic Day Tour is required for extra-guest pricing',
          );
        const priorGuestRate =
          samePackage && saved?.stay.startDate === this.toDateString(startDate)
            ? saved.pricing.breakdown?.find(
                (entry) =>
                  entry.date === saved.stay.startDate &&
                  entry.unit === 'PER_GUEST',
              )
            : undefined;
        sources.push({
          package: priorGuestRate
            ? {
                id: priorGuestRate.sourcePackageId,
                name: priorGuestRate.sourcePackageName,
                basePrice: new Prisma.Decimal(priorGuestRate.unitPrice),
              }
            : packageRecord.additionalGuestPrice
              ? {
                  id: packageRecord.id,
                  name: packageRecord.name,
                  basePrice: packageRecord.additionalGuestPrice,
                }
              : basic[0],
          unit: 'PER_GUEST',
          dates: [startDate],
          quantity: chargedEntranceGuestCount,
          chargeType: 'ENTRANCE',
        });
      }
    }
    if (overnight && chargedAdditionalGuestCount > 0) {
      if (!packageRecord.additionalGuestPrice)
        throw new ConflictException(
          'This overnight package has no additional-guest rate configured',
        );
      sources.push({
        package: {
          id: packageRecord.id,
          name: packageRecord.name,
          basePrice: packageRecord.additionalGuestPrice,
        },
        unit: 'PER_GUEST',
        dates,
        quantity: chargedAdditionalGuestCount,
        chargeType: 'ADDITIONAL_GUEST',
      });
    }
    if (samePackage && saved && !saved.pricing.breakdown) {
      for (const source of sources) {
        const historicalPrice =
          source.chargeType === 'ADDITIONAL_GUEST'
            ? saved.package.additionalGuestPrice
            : source.unit === 'PER_GUEST'
              ? saved.package.entrancePricePerGuest
              : saved.package.basePrice;
        if (!historicalPrice) continue;
        for (const date of source.dates) {
          const day = this.toDateString(date);
          const unchanged =
            source.unit === 'PER_NIGHT'
              ? day >= saved.stay.startDate && day < saved.stay.endDate
              : day === saved.stay.startDate;
          if (unchanged)
            savedEntries.push({
              date: day,
              sourcePackageId: source.package.id,
              sourcePackageName:
                source.package.id === saved.package.id
                  ? saved.package.name
                  : source.package.name,
              ruleId: null,
              ruleKind: 'BASE',
              rateName: 'Historical price',
              unit: source.unit,
              chargeType: source.chargeType,
              unitPrice: historicalPrice,
              quantity: source.quantity,
              subtotal: new Prisma.Decimal(historicalPrice)
                .mul(source.quantity)
                .toFixed(2),
            });
        }
      }
    }
    const breakdown = await this.rates.resolve(database, sources, savedEntries);
    const packageSubtotal = breakdown
      .filter((entry) => entry.chargeType !== 'ENTRANCE')
      .reduce((sum, entry) => sum.add(entry.subtotal), zero);
    const entranceSubtotal = breakdown
      .filter((entry) => entry.chargeType === 'ENTRANCE')
      .reduce((sum, entry) => sum.add(entry.subtotal), zero);
    const guestEntry = breakdown.find(
      (entry) => entry.chargeType === 'ENTRANCE',
    );
    const additionalGuestEntry = breakdown.find(
      (entry) => entry.chargeType === 'ADDITIONAL_GUEST',
    );
    const additionalGuestSubtotal = breakdown
      .filter((entry) => entry.chargeType === 'ADDITIONAL_GUEST')
      .reduce((sum, entry) => sum.add(entry.subtotal), zero);
    const effectiveVoucherCode =
      voucherCode === undefined
        ? (saved?.pricing.voucher?.code ?? null)
        : voucherCode;
    const voucher = effectiveVoucherCode
      ? await this.vouchers.resolveForPricing(
          database,
          effectiveVoucherCode,
          packageRecord.id,
          packageRecord.type,
        )
      : null;
    const preservesExistingVoucher =
      voucher !== null && saved?.pricing.voucher?.id === voucher.id;
    if (voucher && !preservesExistingVoucher)
      await this.voucherRedemptions.assertAvailable(
        database,
        voucher.id,
        {},
        voucherAudience,
      );
    const discount = this.calculateVoucherDiscount(
      voucher,
      breakdown,
      extras,
      dates,
      packageRecord.type,
    );
    const grossTotal = packageSubtotal
      .add(entranceSubtotal)
      .add(extrasSubtotal);
    const totalAmount = grossTotal.sub(discount.discountAmount);
    if (voucher && totalAmount.lessThanOrEqualTo(0))
      throw new BadRequestException(
        'Voucher cannot reduce the booking total to zero',
      );
    return {
      breakdown,
      packageBasePrice: perGuest
        ? null
        : new Prisma.Decimal(breakdown[0].unitPrice),
      additionalGuestPrice:
        packageRecord.additionalGuestPrice ??
        (additionalGuestEntry
          ? new Prisma.Decimal(additionalGuestEntry.unitPrice)
          : guestEntry && !perGuest
            ? new Prisma.Decimal(guestEntry.unitPrice)
            : null),
      entrancePricePerGuest: guestEntry
        ? new Prisma.Decimal(guestEntry.unitPrice)
        : null,
      chargedEntranceGuestCount,
      chargedAdditionalGuestCount,
      packageSubtotal,
      entranceSubtotal,
      additionalGuestSubtotal,
      extrasSubtotal,
      extras,
      voucher: voucher ? this.vouchers.pricingSnapshot(voucher) : null,
      discountAmount: discount.discountAmount,
      discountAllocations: discount.allocations,
      totalAmount,
    };
  }

  private calculateVoucherDiscount(
    voucher: PricingVoucher | null,
    breakdown: PricingEntry[],
    extras: Array<{
      id: string;
      pricingMode: BookingExtraPricingMode;
      unitPrice: string;
      quantity: number;
      subtotal: string;
    }>,
    dates: Date[],
    packageType: PackageType,
  ) {
    const zero = new Prisma.Decimal(0);
    if (!voucher)
      return {
        discountAmount: zero,
        allocations: [] as Array<{
          type: 'PACKAGE' | 'ENTRANCE' | 'EXTRA';
          lineId: string;
          date: string | null;
          eligibleAmount: string;
          discountAmount: string;
        }>,
      };
    const discountFor = (eligible: Prisma.Decimal) => {
      if (eligible.isZero()) return zero;
      const amount =
        voucher.discountType === 'PERCENTAGE'
          ? eligible.mul(voucher.value).div(100).toDecimalPlaces(2)
          : Prisma.Decimal.min(voucher.value, eligible);
      return amount.toDecimalPlaces(2);
    };
    const allocate = (
      lines: Array<{
        type: 'PACKAGE' | 'ENTRANCE' | 'EXTRA';
        lineId: string;
        date: string;
        eligible: Prisma.Decimal;
      }>,
      amount: Prisma.Decimal,
    ) => {
      const total = lines.reduce((sum, line) => sum.add(line.eligible), zero);
      let remaining = BigInt(amount.toFixed(2).replace('.', ''));
      const eligibleCents = lines.map((line) =>
        BigInt(line.eligible.toFixed(2).replace('.', '')),
      );
      const allocations = lines.map((line, index) => {
        const share = total.isZero()
          ? 0n
          : (BigInt(amount.toFixed(2).replace('.', '')) *
              eligibleCents[index]) /
            BigInt(total.toFixed(2).replace('.', ''));
        const cents =
          share > eligibleCents[index] ? eligibleCents[index] : share;
        remaining -= cents;
        return {
          type: line.type,
          lineId: line.lineId,
          date: line.date,
          eligibleAmount: line.eligible.toFixed(2),
          discountAmount: cents,
        };
      });
      for (const allocation of allocations) {
        if (remaining <= 0n) break;
        const eligible = BigInt(allocation.eligibleAmount.replace('.', ''));
        const assigned = allocation.discountAmount;
        const increment =
          remaining < eligible - assigned ? remaining : eligible - assigned;
        allocation.discountAmount += increment;
        remaining -= increment;
      }
      return allocations.map((allocation) => ({
        type: allocation.type,
        lineId: allocation.lineId,
        date: allocation.date,
        eligibleAmount: allocation.eligibleAmount,
        discountAmount: new Prisma.Decimal(allocation.discountAmount.toString())
          .div(100)
          .toFixed(2),
      }));
    };
    const packageLines: Array<{
      type: 'PACKAGE' | 'ENTRANCE' | 'EXTRA';
      lineId: string;
      date: string;
      eligible: Prisma.Decimal;
    }> = breakdown.map((entry) => ({
      type:
        (entry.chargeType ??
          (entry.unit === 'PER_GUEST' ? 'ENTRANCE' : 'PACKAGE')) === 'ENTRANCE'
          ? ('ENTRANCE' as const)
          : ('PACKAGE' as const),
      lineId: entry.sourcePackageId,
      date: entry.date,
      eligible: new Prisma.Decimal(entry.subtotal),
    }));
    if (voucher.applicationBasis === 'SUBTOTAL') {
      const lines = packageLines.concat(
        voucher.chargeScope === 'PACKAGE_AND_EXTRAS'
          ? extras.map((extra) => ({
              type: 'EXTRA' as const,
              lineId: extra.id,
              date: dates[0] ? this.toDateString(dates[0]) : '',
              eligible: new Prisma.Decimal(extra.subtotal),
            }))
          : [],
      );
      const eligible = lines.reduce(
        (sum, line) => sum.add(line.eligible),
        zero,
      );
      const amount = discountFor(eligible);
      return {
        discountAmount: amount,
        allocations: allocate(lines, amount),
      };
    }
    if (packageType !== PackageType.OVERNIGHT)
      throw new BadRequestException(
        'Per-night vouchers require an overnight package',
      );
    const allocations = dates.flatMap((date) => {
      const day = this.toDateString(date);
      const lines = packageLines
        .filter((line) => line.date === day)
        .concat(
          voucher.chargeScope === 'PACKAGE_AND_EXTRAS'
            ? extras
                .filter(({ pricingMode }) => pricingMode === 'PER_NIGHT')
                .map((extra) => ({
                  type: 'EXTRA' as const,
                  lineId: extra.id,
                  date: day,
                  eligible: new Prisma.Decimal(extra.unitPrice),
                }))
            : [],
        );
      const eligible = lines.reduce(
        (sum, line) => sum.add(line.eligible),
        zero,
      );
      return allocate(lines, discountFor(eligible));
    });
    return {
      discountAmount: allocations.reduce(
        (sum, allocation) => sum.add(allocation.discountAmount),
        zero,
      ),
      allocations,
    };
  }

  private toPublicResponse(
    record: ReservationRecord,
  ): PublicReservationResponseDto {
    const paymentSummary = calculatePaymentSummary(record);
    return {
      bookingVersion: record.bookingVersion ?? 0,
      changeStatus: record.changes?.some((x) => x.status === 'AWAITING_CONTACT')
        ? 'AWAITING_CONTACT'
        : record.changes?.length
          ? 'PENDING_REVIEW'
          : 'NONE',
      bookingReference: record.bookingReference,
      bookingType: record.bookingType ?? 'ADVANCE_RESERVATION',
      status: record.status,
      package: {
        id: record.packageId,
        name: record.packageName,
        type: record.packageType,
        pricingMode: record.pricingMode,
        basePrice: record.packageBasePrice?.toFixed(2) ?? null,
        additionalGuestPrice: record.additionalGuestPrice?.toFixed(2) ?? null,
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
      schedule: toStaySchedule(
        record.packageType,
        this.toDateString(record.startDate),
        this.toDateString(record.endDate),
        {
          checkInTime: record.checkInTime,
          checkOutTime: record.checkOutTime,
        },
      ),
      lifecycle: {
        checkedInAt: record.checkedInAt?.toISOString() ?? null,
        checkedOutAt: record.checkedOutAt?.toISOString() ?? null,
      },
      contact: {
        firstName: record.contactFirstName,
        lastName: record.contactLastName,
        email: record.contactEmail,
        phone: record.contactPhone,
      },
      specialRequests: record.specialRequests,
      extras: record.extras.map((extra) => ({
        id: extra.bookingExtraId,
        name: extra.name,
        pricingMode: extra.pricingMode,
        unitPrice: extra.unitPrice.toFixed(2),
        quantity: extra.quantity,
        subtotal: extra.subtotal.toFixed(2),
        effect: extra.effect,
        earlyCheckInTime: extra.earlyCheckInTime,
      })),
      occupantRegistration: {
        expectedCount: record.guestCount,
        registeredCount: record._count.occupants,
        complete: record._count.occupants === record.guestCount,
      },
      pricing: {
        breakdown:
          record.pricingBreakdown === null
            ? null
            : pricingBreakdownSchema.parse(record.pricingBreakdown),
        chargedEntranceGuestCount: record.chargedEntranceGuestCount,
        chargedAdditionalGuestCount: record.chargedAdditionalGuestCount ?? 0,
        packageSubtotal: record.packageSubtotal.toFixed(2),
        entranceSubtotal: record.entranceSubtotal.toFixed(2),
        additionalGuestSubtotal:
          record.additionalGuestSubtotal?.toFixed(2) ?? '0.00',
        extrasSubtotal: record.extrasSubtotal.toFixed(2),
        voucher: record.voucherSnapshot
          ? voucherEvidenceSchema.parse(record.voucherSnapshot)
          : null,
        discountAmount: record.discountAmount.toFixed(2),
        discountAllocations: record.voucherSnapshot
          ? voucherEvidenceSchema.parse(record.voucherSnapshot)
              .discountAllocations
          : [],
        totalAmount: record.totalAmount.toFixed(2),
      },
      paymentSummary: toPaymentSummaryResponse(paymentSummary),
      deposit: {
        paymentOption: record.paymentOption,
        percentage: record.depositPercentage,
        requiredAmount: record.requiredDepositAmount.toFixed(2),
        satisfied: paymentSummary.availablePaidAmount.greaterThanOrEqualTo(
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
