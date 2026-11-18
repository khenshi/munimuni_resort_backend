import { bookingFinancialSelect } from '../payments/payment-summary';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  ConflictException,
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  calculatePaymentSummary,
  paymentSummaryPaymentsSelect,
  toPaymentSummaryResponse,
} from '../payments/payment-summary';
import { ReservationManagementService } from './reservation-management.service';
import { outstandingRentalBlockers } from '../equipment-rentals/rental-summary';
import { toStaySchedule } from './stay-schedule';
import { HousekeepingService } from '../housekeeping/housekeeping.service';
import type {
  StayBlocker,
  StayReadinessResponseDto,
  StayActionDto,
  StayWarning,
} from './dto/reservation-stays.dto';

const staySelect = {
  changes: {
    where: {
      status: { in: ['PENDING', 'AWAITING_CONTACT', 'AWAITING_PAYMENT'] },
    },
    select: { id: true, status: true },
  },
  id: true,
  status: true,
  packageType: true,
  startDate: true,
  endDate: true,
  checkInTime: true,
  checkOutTime: true,
  guestCount: true,
  ...bookingFinancialSelect,
  totalAmount: true,
  additionalCharges: { select: { subtotal: true } },
  payments: { select: paymentSummaryPaymentsSelect },
  _count: { select: { occupants: true } },
  accommodationRequirements: {
    select: {
      accommodationTypeId: true,
      quantity: true,
      unitAssignments: {
        select: {
          accommodationUnitId: true,
          blocksAvailability: true,
          startDate: true,
          endDate: true,
          accommodationUnit: {
            select: { status: true, accommodationTypeId: true },
          },
        },
      },
    },
  },
} satisfies Prisma.ReservationSelect;
type StayRecord = Prisma.ReservationGetPayload<{ select: typeof staySelect }>;

@Injectable()
export class ReservationStaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly management: ReservationManagementService,
    private readonly housekeeping: HousekeepingService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async readiness(id: string): Promise<StayReadinessResponseDto> {
    return this.prisma.$transaction(async (tx) =>
      this.evaluate(tx, await this.find(tx, id), new Date()),
    );
  }

  async checkIn(
    actor: AccessTokenPayload,
    id: string,
    dto: StayActionDto = {},
    context: SessionContext = {},
  ) {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await this.lockReservation(tx, id);
          let record = await this.find(tx, id);
          if (record.status === 'CHECKED_IN') return;
          await this.lockUnits(tx, this.unitIds(record));
          record = await this.find(tx, id);
          const now = new Date();
          const readiness = await this.evaluate(tx, record, now);
          this.assertEligible(readiness.checkIn.blockers);
          const unitIds = this.unitIds(record);
          if (unitIds.length)
            await tx.reservationUnitOccupancy.createMany({
              data: unitIds.map((accommodationUnitId) => ({
                accommodationUnitId,
                reservationId: id,
                occupiedAt: now,
              })),
            });
          await this.housekeeping.issueRoomMaterialsAtCheckIn(
            tx,
            id,
            unitIds,
            actor,
            dto.roomMaterials ?? null,
            context,
          );
          await tx.reservation.update({
            where: { id },
            data: {
              status: 'CHECKED_IN',
              checkedInAt: now,
              checkedInByUserId: actor.sub,
            },
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'reservation.checked_in',
              targetType: 'RESERVATION',
              targetId: id,
              details: {
                before: record.status,
                after: 'CHECKED_IN',
                checkedInAt: now.toISOString(),
              },
              context,
            },
            tx,
          );
          await this.notifications?.publish(tx, {
            actorUserId: actor.sub,
            action: 'reservation.checked_in',
            targetType: 'RESERVATION',
            targetId: id,
            details: {
              before: record.status,
              after: 'CHECKED_IN',
              checkedInAt: now.toISOString(),
            },
          });
        },
        { timeout: 10_000 },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'A unit is already occupied',
          blockers: ['UNIT_OCCUPIED'],
        });
      }
      throw error;
    }
    return this.management.findOne(id);
  }

  async checkOut(
    actor: AccessTokenPayload,
    id: string,
    dto: StayActionDto = {},
    context: SessionContext = {},
  ) {
    let unitIdsForTask: string[] = [];
    await this.prisma.$transaction(
      async (tx) => {
        await this.lockReservation(tx, id);
        const record = await this.find(tx, id);
        if (record.status === 'CHECKED_OUT') {
          unitIdsForTask = this.unitIds(record);
          return;
        }
        const occupancy = await tx.reservationUnitOccupancy.findMany({
          where: { reservationId: id },
          select: { accommodationUnitId: true },
        });
        await this.lockUnits(tx, [
          ...new Set([
            ...this.unitIds(record),
            ...occupancy.map((row) => row.accommodationUnitId),
          ]),
        ]);
        const now = new Date();
        const current = await this.find(tx, id);
        const readiness = await this.evaluate(tx, current, now);
        this.assertEligible(
          readiness.checkOut.blockers.filter(
            (blocker) => blocker !== 'ROOM_MATERIAL_INSPECTION_REQUIRED',
          ),
        );
        const occupiedUnitIds = occupancy.map((row) => row.accommodationUnitId);
        if (readiness.checkOut.rooms.some((room) => room.materials.length))
          await this.housekeeping.inspectRoomMaterialsAtCheckout(
            tx,
            id,
            occupiedUnitIds,
            actor,
            dto.inspection ?? [],
            context,
          );
        if (record.packageType === 'OVERNIGHT')
          await tx.reservationUnitAssignment.updateMany({
            where: {
              reservationRequirement: { reservationId: id },
              blocksAvailability: true,
            },
            data: { blocksAvailability: false },
          });
        unitIdsForTask = [...new Set(occupiedUnitIds)];
        await tx.reservationUnitOccupancy.deleteMany({
          where: { reservationId: id },
        });
        const rentalCharges = await tx.equipmentRentalCharge.aggregate({
          where: { rental: { reservationId: id } },
          _sum: { amount: true },
        });
        const bookingSales = record.totalAmount
          .add(
            record.additionalCharges.reduce(
              (v, c) => v.add(c.subtotal),
              new Prisma.Decimal(0),
            ),
          )
          .add(
            record.financialAdjustments.reduce(
              (v, c) => v.add(c.amount),
              new Prisma.Decimal(0),
            ),
          );
        await tx.reservation.update({
          where: { id },
          data: {
            completedBookingSales: bookingSales,
            completedRentalSales:
              rentalCharges._sum.amount ?? new Prisma.Decimal(0),
            status: 'CHECKED_OUT',
            checkedOutAt: now,
            checkedOutByUserId: actor.sub,
          },
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'reservation.checked_out',
            targetType: 'RESERVATION',
            targetId: id,
            details: {
              before: record.status,
              after: 'CHECKED_OUT',
              checkedOutAt: now.toISOString(),
            },
            context,
          },
          tx,
        );
        await this.notifications?.publish(tx, {
          actorUserId: actor.sub,
          action: 'reservation.checked_out',
          targetType: 'RESERVATION',
          targetId: id,
          details: {
            before: record.status,
            after: 'CHECKED_OUT',
            checkedOutAt: now.toISOString(),
          },
        });
      },
      { timeout: 10_000 },
    );
    if (unitIdsForTask.length)
      await this.prisma.$transaction((tx) =>
        this.housekeeping.createCheckoutTasks(
          tx,
          id,
          unitIdsForTask,
          actor.sub,
          context,
        ),
      );
    return this.management.findOne(id);
  }

  private async find(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<StayRecord> {
    const record = await tx.reservation.findUnique({
      where: { id },
      select: staySelect,
    });
    if (!record) throw new NotFoundException('Reservation not found');
    return record;
  }
  private unitIds(record: StayRecord) {
    return record.accommodationRequirements.flatMap((requirement) =>
      requirement.unitAssignments.map((row) => row.accommodationUnitId),
    );
  }
  private async evaluate(
    tx: Prisma.TransactionClient,
    record: StayRecord,
    now: Date,
  ): Promise<StayReadinessResponseDto> {
    const start = record.startDate.toISOString().slice(0, 10),
      end = record.endDate.toISOString().slice(0, 10);
    const schedule = toStaySchedule(record.packageType, start, end, {
      checkInTime: record.checkInTime,
      checkOutTime: record.checkOutTime,
    });
    const today = new Date(now.getTime() + 8 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const complete = record._count.occupants === record.guestCount;
    const summary = toPaymentSummaryResponse(calculatePaymentSummary(record));
    const checkIn: StayBlocker[] = [],
      checkOut: StayBlocker[] = [],
      checkInWarnings: StayWarning[] = [];
    if (record.changes?.some((x) => x.status === 'PENDING'))
      checkIn.push('BOOKING_REQUEST_PENDING');
    if (record.changes?.some((x) => x.status === 'AWAITING_CONTACT'))
      checkIn.push('AWAITING_CONTACT');
    if (record.changes?.some((x) => x.status === 'AWAITING_PAYMENT'))
      checkIn.push('BOOKING_PAYMENT_PENDING');
    if (record.status !== 'CONFIRMED') checkIn.push('WRONG_STATUS');
    if (record.status !== 'CHECKED_IN') checkOut.push('WRONG_STATUS');
    if (
      record.packageType === 'DAY_TOUR'
        ? today !== start
        : today < start || today >= end
    )
      checkIn.push('OUTSIDE_BOOKED_DATES');
    if (now.getTime() < Date.parse(schedule.scheduledCheckInAt))
      checkIn.push('BEFORE_CHECK_IN_TIME');
    if (now.getTime() >= Date.parse(schedule.scheduledCheckOutAt))
      checkIn.push('CHECK_IN_WINDOW_ENDED');
    if (!complete) {
      checkIn.push('INCOMPLETE_OCCUPANTS');
      checkOut.push('INCOMPLETE_OCCUPANTS');
    }
    if (summary.balanceDue !== '0.00') {
      checkIn.push('PAYMENT_DUE');
      checkOut.push('PAYMENT_DUE');
    }
    const promisedRefund = record.settlements?.some((s) =>
      s.agreedAmount.greaterThan(
        s.refunds
          .filter((r) => !r.voidedAt)
          .reduce((v, r) => v.add(r.amount), new Prisma.Decimal(0)),
      ),
    );
    if (promisedRefund) checkOut.push('REFUND_PAYOUT_DUE');
    if (promisedRefund && record.status === 'CONFIRMED')
      checkIn.push('REFUND_PAYOUT_DUE');
    const rentals = await outstandingRentalBlockers(tx, record.id);
    if (rentals.unreturned) checkOut.push('RENTAL_ITEMS_OUTSTANDING');
    if (rentals.unpaid) checkOut.push('RENTAL_PAYMENT_DUE');
    const ids = this.unitIds(record);
    const roomMaterialPreview =
      await this.housekeeping.roomMaterialCheckInPreview(tx, record.id, ids);
    if (
      record.status === 'CHECKED_IN' &&
      !roomMaterialPreview.inspectionComplete &&
      roomMaterialPreview.rooms.some((room) => room.materials.length)
    )
      checkOut.push('ROOM_MATERIAL_INSPECTION_REQUIRED');
    if (
      new Set(ids).size !== ids.length ||
      record.accommodationRequirements.some(
        (requirement) =>
          requirement.unitAssignments.length !== requirement.quantity ||
          requirement.unitAssignments.some(
            (row) =>
              !row.blocksAvailability ||
              row.startDate.getTime() !== record.startDate.getTime() ||
              row.endDate.getTime() !== record.endDate.getTime() ||
              row.accommodationUnit.status !== 'ACTIVE' ||
              row.accommodationUnit.accommodationTypeId !==
                requirement.accommodationTypeId,
          ),
      )
    ) {
      checkIn.push('INVALID_ASSIGNMENTS');
    }
    if (ids.length) {
      const occupied = await tx.reservationUnitOccupancy.findFirst({
        where: {
          accommodationUnitId: { in: ids },
          reservationId: { not: record.id },
        },
        select: { accommodationUnitId: true },
      });
      const overlap = await tx.reservationUnitAssignment.findFirst({
        where: {
          accommodationUnitId: { in: ids },
          blocksAvailability: true,
          startDate: { lt: record.endDate },
          endDate: { gt: record.startDate },
          OR: [
            { reservationRequirement: { reservationId: { not: record.id } } },
            { bookingPaymentRequestId: { not: null } },
            { bookingChangeId: { not: null } },
          ],
        },
        select: { id: true },
      });
      if (occupied) checkIn.push('UNIT_OCCUPIED');
      if (overlap && !checkIn.includes('INVALID_ASSIGNMENTS'))
        checkIn.push('INVALID_ASSIGNMENTS');
      const openHousekeeping = await tx.housekeepingTask.findFirst({
        where: {
          accommodationUnitId: { in: ids },
          status: { in: ['PENDING', 'IN_PROGRESS'] },
        },
        select: { id: true },
      });
      if (openHousekeeping) checkInWarnings.push('HOUSEKEEPING_PENDING');
    }
    const checkoutRooms = roomMaterialPreview.rooms.map((room) => ({
      ...room,
      materials: room.materials.map((item) => ({
        material: item.material,
        requiredQuantity: item.requiredQuantity,
        currentQuantity: item.currentQuantity,
      })),
    }));
    return {
      reservationId: record.id,
      status: record.status,
      evaluatedAt: now.toISOString(),
      schedule,
      overdue:
        record.status === 'CHECKED_IN' &&
        now.getTime() >= Date.parse(schedule.scheduledCheckOutAt),
      occupantRegistration: {
        expectedCount: record.guestCount,
        registeredCount: record._count.occupants,
        complete,
      },
      paymentSummary: summary,
      checkIn: {
        eligible: !checkIn.length,
        blockers: checkIn,
        warnings: checkInWarnings,
        rooms: roomMaterialPreview.rooms,
      },
      checkOut: {
        eligible: !checkOut.length,
        blockers: checkOut,
        rooms: checkoutRooms,
      },
    };
  }
  private assertEligible(blockers: StayBlocker[]) {
    if (blockers.length)
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Reservation is not ready for this stay action',
        blockers,
      });
  }
  private async lockReservation(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${id}`}, 0))::text AS lock`,
    );
  }
  private async lockUnits(tx: Prisma.TransactionClient, ids: string[]) {
    for (const id of [...new Set(ids)].sort()) {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${id}`}, 0))::text AS lock`,
      );
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM accommodation_units WHERE id = ${id}::uuid FOR UPDATE`,
      );
    }
  }
}
