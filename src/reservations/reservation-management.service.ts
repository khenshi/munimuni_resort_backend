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
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import {
  AccommodationUnitStatus,
  PackageType,
  ReservationStatus,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  calculatePaymentSummary,
  paymentSummaryPaymentsSelect,
  toPaymentSummaryResponse,
} from '../payments/payment-summary';
import {
  ExtendPaymentDeadlineDto,
  ListReservationsQueryDto,
  ReplaceReservationAssignmentsDto,
  StaffReservationListResponseDto,
  StaffReservationResponseDto,
  UpdateReservationNotesDto,
  UpdateReservationStatusDto,
} from './dto/reservations.dto';
import { ReservationExpirationService } from './reservation-expiration.service';
import { ReservationConfirmationService } from './reservation-confirmation.service';

const staffReservationSelect = {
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
  internalNotes: true,
  packageBasePrice: true,
  entrancePricePerGuest: true,
  includedGuests: true,
  chargedEntranceGuestCount: true,
  packageSubtotal: true,
  entranceSubtotal: true,
  extrasSubtotal: true,
  ...bookingFinancialSelect,
  totalAmount: true,
  depositPercentage: true,
  requiredDepositAmount: true,
  paymentDeadline: true,
  checkedInByUserId: true,
  checkedOutByUserId: true,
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
  accommodationRequirements: {
    select: {
      id: true,
      accommodationTypeId: true,
      accommodationTypeName: true,
      maxGuestsPerUnit: true,
      quantity: true,
      unitAssignments: {
        select: {
          id: true,
          accommodationUnit: {
            select: { id: true, code: true, name: true },
          },
        },
        orderBy: { accommodationUnit: { code: 'asc' as const } },
      },
    },
    orderBy: { accommodationTypeName: 'asc' as const },
  },
  payments: { select: paymentSummaryPaymentsSelect },
  _count: { select: { occupants: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ReservationSelect;

type StaffReservationRecord = Prisma.ReservationGetPayload<{
  select: typeof staffReservationSelect;
}>;

const ALLOWED_STATUS_TRANSITIONS: Record<
  ReservationStatus,
  readonly ReservationStatus[]
> = {
  PENDING: [
    ReservationStatus.CONFIRMED,
    ReservationStatus.REJECTED,
    ReservationStatus.CANCELLED,
    ReservationStatus.EXPIRED,
  ],
  CONFIRMED: [ReservationStatus.CANCELLED],
  CHECKED_IN: [],
  CHECKED_OUT: [],
  REJECTED: [],
  CANCELLED: [],
  EXPIRED: [],
};

@Injectable()
export class ReservationManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly expiration: ReservationExpirationService,
    private readonly confirmation: ReservationConfirmationService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async findAll(
    query: ListReservationsQueryDto,
  ): Promise<StaffReservationListResponseDto> {
    await this.expiration.expireDue();
    const where: Prisma.ReservationWhereInput = {
      status: query.overdue === undefined ? query.status : 'CHECKED_IN',
      AND:
        query.overdue === undefined
          ? undefined
          : this.overdueFilter(query.overdue, new Date()),
      packageType: query.type,
      bookingType: query.bookingType,
      startDate:
        query.from || query.to
          ? {
              gte: query.from ? this.toDatabaseDate(query.from) : undefined,
              lte: query.to ? this.toDatabaseDate(query.to) : undefined,
            }
          : undefined,
      OR: query.search
        ? [
            {
              bookingReference: {
                contains: query.search,
                mode: 'insensitive',
              },
            },
            { packageName: { contains: query.search, mode: 'insensitive' } },
            {
              contactFirstName: {
                contains: query.search,
                mode: 'insensitive',
              },
            },
            {
              contactLastName: {
                contains: query.search,
                mode: 'insensitive',
              },
            },
            { contactEmail: { contains: query.search, mode: 'insensitive' } },
            { contactPhone: { contains: query.search } },
          ]
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.reservation.findMany({
        where,
        select: staffReservationSelect,
        orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.reservation.count({ where }),
    ]);
    return {
      data: records.map((record) => this.toResponse(record)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  private overdueFilter(
    overdue: boolean,
    now: Date,
  ): Prisma.ReservationWhereInput {
    // Manila has a fixed UTC+08 offset; clocks are validated, zero-padded HH:mm.
    const local = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString();
    const today = this.toDatabaseDate(local.slice(0, 10));
    const clock = local.slice(11, 16);
    const departure = (
      field: 'startDate' | 'endDate',
    ): Prisma.ReservationWhereInput => ({
      OR: overdue
        ? [
            { [field]: { lt: today } },
            { [field]: today, checkOutTime: { lte: clock } },
          ]
        : [
            { [field]: { gt: today } },
            { [field]: today, checkOutTime: { gt: clock } },
          ],
    });
    return {
      OR: [
        { packageType: 'OVERNIGHT', ...departure('endDate') },
        { packageType: 'DAY_TOUR', ...departure('startDate') },
      ],
    };
  }

  async findOne(id: string): Promise<StaffReservationResponseDto> {
    await this.expiration.expireOne(id);
    const record = await this.prisma.reservation.findUnique({
      where: { id },
      select: staffReservationSelect,
    });
    if (!record) throw new NotFoundException('Reservation not found');
    return this.toResponse(record);
  }

  async updateStatus(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateReservationStatusDto,
    context: SessionContext,
  ): Promise<StaffReservationResponseDto> {
    if (dto.status === 'CANCELLED')
      throw new BadRequestException(
        'Use the reason-required cancellation workflow',
      );
    await this.expiration.expireOne(id);
    return this.prisma.$transaction(async (transaction) => {
      await this.lockReservation(transaction, id);
      const before = await transaction.reservation.findUnique({
        where: { id },
        select: staffReservationSelect,
      });
      if (!before) throw new NotFoundException('Reservation not found');
      if (before.status === dto.status) return this.toResponse(before);
      if (!ALLOWED_STATUS_TRANSITIONS[before.status].includes(dto.status)) {
        throw new BadRequestException(
          `Reservation cannot move from ${before.status} to ${dto.status}`,
        );
      }
      if (
        dto.status === 'REJECTED' &&
        calculatePaymentSummary(before).netPaidAmount.greaterThan(0)
      )
        throw new BadRequestException(
          'Paid bookings require the cancellation workflow',
        );
      if (dto.status === ReservationStatus.CONFIRMED) {
        const outcome = await this.confirmation.evaluate(
          transaction,
          id,
          actor,
          context,
        );
        if (outcome.state === 'NOT_ELIGIBLE') {
          throw new BadRequestException(
            'The required deposit must be verified before confirmation',
          );
        }
        if (outcome.state === 'AWAITING_UNIT_ASSIGNMENT') {
          throw new ConflictException(
            `No available units for: ${outcome.accommodationTypeNames.join(', ')}`,
          );
        }
        const confirmed = await transaction.reservation.findUnique({
          where: { id },
          select: staffReservationSelect,
        });
        if (!confirmed) throw new NotFoundException('Reservation not found');
        return this.toResponse(confirmed);
      }

      const after = await transaction.reservation.update({
        where: { id },
        data: {
          status: dto.status,
        },
        select: staffReservationSelect,
      });
      if (
        dto.status === ReservationStatus.REJECTED ||
        dto.status === ReservationStatus.CANCELLED
      ) {
        await transaction.reservationUnitAssignment.updateMany({
          where: {
            reservationRequirement: { reservationId: id },
            blocksAvailability: true,
          },
          data: { blocksAvailability: false },
        });
      }
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'RESERVATION_STATUS_UPDATED',
          targetType: 'RESERVATION',
          targetId: id,
          details: { before: before.status, after: after.status },
          context,
        },
        transaction,
      );
      await this.notifications?.publish(transaction, {
        actorUserId: actor.sub,
        action: 'RESERVATION_STATUS_UPDATED',
        targetType: 'RESERVATION',
        targetId: id,
        details: { before: before.status, after: after.status },
      });
      return this.toResponse(after);
    });
  }

  async updateNotes(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateReservationNotesDto,
    context: SessionContext,
  ): Promise<StaffReservationResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockReservation(transaction, id);
      const before = await transaction.reservation.findUnique({
        where: { id },
        select: staffReservationSelect,
      });
      if (!before) throw new NotFoundException('Reservation not found');

      const after = await transaction.reservation.update({
        where: { id },
        data: { internalNotes: dto.internalNotes },
        select: staffReservationSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'RESERVATION_NOTES_UPDATED',
          targetType: 'RESERVATION',
          targetId: id,
          details: {
            changed: before.internalNotes !== after.internalNotes,
            cleared: after.internalNotes === null,
          },
          context,
        },
        transaction,
      );
      return this.toResponse(after);
    });
  }

  async extendPaymentDeadline(
    actor: AccessTokenPayload,
    id: string,
    dto: ExtendPaymentDeadlineDto,
    context: SessionContext,
  ): Promise<StaffReservationResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockReservation(transaction, id);
      const before = await transaction.reservation.findUnique({
        where: { id },
        select: staffReservationSelect,
      });
      if (!before) throw new NotFoundException('Reservation not found');
      if (before.status !== ReservationStatus.PENDING) {
        throw new BadRequestException(
          'Only pending reservations can receive a payment extension',
        );
      }
      if (!before.paymentDeadline) {
        throw new ConflictException(
          'This reservation has no payment deadline to extend',
        );
      }
      const paymentDeadline = new Date(dto.paymentDeadline);
      if (paymentDeadline <= new Date()) {
        throw new BadRequestException(
          'The new payment deadline must be in the future',
        );
      }
      if (paymentDeadline <= before.paymentDeadline) {
        throw new BadRequestException(
          'The new payment deadline must be later than the current deadline',
        );
      }
      if (paymentDeadline > new Date(Date.now() + 30 * 86_400_000)) {
        throw new BadRequestException(
          'The payment deadline cannot be extended beyond 30 days',
        );
      }
      const after = await transaction.reservation.update({
        where: { id },
        data: { paymentDeadline },
        select: staffReservationSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'reservation.payment_deadline_extended',
          targetType: 'RESERVATION',
          targetId: id,
          details: {
            before: before.paymentDeadline.toISOString(),
            after: paymentDeadline.toISOString(),
            reasonProvided: dto.reason.length > 0,
          },
          context,
        },
        transaction,
      );
      await this.notifications?.publish(transaction, {
        actorUserId: actor.sub,
        action: 'reservation.payment_deadline_extended',
        targetType: 'RESERVATION',
        targetId: id,
        details: {
          before: before.paymentDeadline.toISOString(),
          after: paymentDeadline.toISOString(),
          reasonProvided: dto.reason.length > 0,
        },
      });
      return this.toResponse(after);
    });
  }

  async replaceAssignments(
    actor: AccessTokenPayload,
    id: string,
    dto: ReplaceReservationAssignmentsDto,
    context: SessionContext,
  ): Promise<StaffReservationResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.lockReservation(transaction, id);
        const before = await transaction.reservation.findUnique({
          where: { id },
          select: staffReservationSelect,
        });
        if (!before) throw new NotFoundException('Reservation not found');
        if (
          before.status !== ReservationStatus.PENDING &&
          before.status !== ReservationStatus.CONFIRMED
        ) {
          throw new BadRequestException(
            'Units can only be assigned to pending or confirmed reservations',
          );
        }
        const requestedUnits = dto.assignments.flatMap(
          ({ accommodationTypeId, unitIds }) => {
            const requirement = before.accommodationRequirements.find(
              (item) => item.accommodationTypeId === accommodationTypeId,
            );
            if (!requirement) {
              throw new BadRequestException(
                'Every assignment must match a reservation requirement',
              );
            }
            if (unitIds.length > requirement.quantity) {
              throw new BadRequestException(
                `Assigned units exceed the requirement for ${requirement.accommodationTypeName}`,
              );
            }
            return unitIds.map((unitId) => ({ requirement, unitId }));
          },
        );
        if (
          before.status === ReservationStatus.CONFIRMED &&
          before.accommodationRequirements.some((requirement) => {
            const requested = dto.assignments.find(
              ({ accommodationTypeId }) =>
                accommodationTypeId === requirement.accommodationTypeId,
            );
            return (requested?.unitIds.length ?? 0) !== requirement.quantity;
          })
        ) {
          throw new BadRequestException(
            'Confirmed reservations must keep every required unit assigned',
          );
        }
        const unitIds = requestedUnits.map(({ unitId }) => unitId);
        for (const unitId of [...unitIds].sort()) {
          await this.lockUnit(transaction, unitId);
        }
        const units = await transaction.accommodationUnit.findMany({
          where: { id: { in: unitIds } },
          select: {
            id: true,
            accommodationTypeId: true,
            code: true,
            status: true,
          },
        });
        if (units.length !== unitIds.length) {
          throw new BadRequestException('Every accommodation unit must exist');
        }
        for (const requested of requestedUnits) {
          const unit = units.find(
            ({ id: unitId }) => unitId === requested.unitId,
          );
          if (!unit || unit.status !== AccommodationUnitStatus.ACTIVE) {
            throw new BadRequestException(
              'Every assigned accommodation unit must be active',
            );
          }
          if (
            unit.accommodationTypeId !==
            requested.requirement.accommodationTypeId
          ) {
            throw new BadRequestException(
              `Unit ${unit.code} does not match its accommodation requirement`,
            );
          }
        }

        const overlap = await transaction.reservationUnitAssignment.findFirst({
          where: blockingUnitAssignmentsWhere(
            unitIds,
            before.startDate,
            before.endDate,
            id,
          ),
          select: { accommodationUnit: { select: { code: true } } },
        });
        if (overlap) {
          throw new ConflictException(
            `Unit ${overlap.accommodationUnit.code} is already assigned for overlapping dates`,
          );
        }

        const overdue = await findOverdueOccupiedUnits(transaction, [
          ...new Set(
            requestedUnits.map((item) => item.requirement.accommodationTypeId),
          ),
        ]);
        if (overdue.some((row) => unitIds.includes(row.accommodationUnitId))) {
          throw new ConflictException(
            'An accommodation unit is still occupied by an overdue stay',
          );
        }
        const previousUnitIds = before.accommodationRequirements.flatMap(
          ({ unitAssignments }) =>
            unitAssignments.map(
              ({ accommodationUnit }) => accommodationUnit.id,
            ),
        );
        await transaction.reservationUnitAssignment.deleteMany({
          where: { reservationRequirement: { reservationId: id } },
        });
        if (requestedUnits.length > 0) {
          await transaction.reservationUnitAssignment.createMany({
            data: requestedUnits.map(({ requirement, unitId }) => ({
              reservationRequirementId: requirement.id,
              accommodationUnitId: unitId,
              startDate: before.startDate,
              endDate: before.endDate,
              blocksAvailability: true,
            })),
          });
        }
        if (before.status === ReservationStatus.PENDING) {
          await this.confirmation.evaluate(transaction, id, actor, context);
        }
        const after = await transaction.reservation.findUnique({
          where: { id },
          select: staffReservationSelect,
        });
        if (!after) throw new NotFoundException('Reservation not found');
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'RESERVATION_UNITS_ASSIGNED',
            targetType: 'RESERVATION',
            targetId: id,
            details: {
              beforeUnitIds: previousUnitIds,
              afterUnitIds: unitIds,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'RESERVATION_UNITS_ASSIGNED',
          targetType: 'RESERVATION',
          targetId: id,
          details: {
            beforeUnitIds: previousUnitIds,
            afterUnitIds: unitIds,
          },
        });
        return this.toResponse(after);
      });
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2004'
      ) {
        throw new ConflictException(
          'An accommodation unit is already assigned for overlapping dates',
        );
      }
      throw error;
    }
  }

  private async lockReservation(
    transaction: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${id}`}, 0))::text AS lock`,
    );
  }

  private async lockUnit(
    transaction: Prisma.TransactionClient,
    unitId: string,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${unitId}`}, 0))::text AS lock`,
    );
  }

  private toResponse(
    record: StaffReservationRecord,
  ): StaffReservationResponseDto {
    const paymentSummary = calculatePaymentSummary(record);
    return {
      id: record.id,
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
        entrancePricePerGuest: record.entrancePricePerGuest?.toFixed(2) ?? null,
        includedGuests: record.includedGuests,
        inclusions: record.inclusions.map(({ text }) => text),
        accommodationRequirements: record.accommodationRequirements,
      },
      stay: {
        startDate: this.toDateString(record.startDate),
        endDate: this.toDateString(record.endDate),
        guestCount: record.guestCount,
        numberOfNights:
          record.packageType === PackageType.OVERNIGHT
            ? Math.round(
                (record.endDate.getTime() - record.startDate.getTime()) /
                  86_400_000,
              )
            : 0,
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
        checkedInByUserId: record.checkedInByUserId ?? null,
        checkedOutByUserId: record.checkedOutByUserId ?? null,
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
      internalNotes: record.internalNotes,
      unitAssignments: record.accommodationRequirements.flatMap((requirement) =>
        requirement.unitAssignments.map(({ id, accommodationUnit }) => ({
          id,
          accommodationType: {
            id: requirement.accommodationTypeId,
            name: requirement.accommodationTypeName,
          },
          unit: accommodationUnit,
        })),
      ),
      pricing: {
        chargedEntranceGuestCount: record.chargedEntranceGuestCount,
        packageSubtotal: record.packageSubtotal.toFixed(2),
        entranceSubtotal: record.entranceSubtotal.toFixed(2),
        extrasSubtotal: record.extrasSubtotal.toFixed(2),
        totalAmount: record.totalAmount.toFixed(2),
      },
      paymentSummary: toPaymentSummaryResponse(paymentSummary),
      deposit: {
        percentage: record.depositPercentage,
        requiredAmount: record.requiredDepositAmount.toFixed(2),
        paymentDeadline: record.paymentDeadline?.toISOString() ?? null,
        satisfied: paymentSummary.availablePaidAmount.greaterThanOrEqualTo(
          record.requiredDepositAmount,
        ),
      },
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toDatabaseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}
