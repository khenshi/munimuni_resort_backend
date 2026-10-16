import { CatalogCacheService } from '../common/cache/catalog-cache.service';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  Optional,
  Injectable,
  HttpException,
  InternalServerErrorException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { bookingPaymentSnapshotSchema } from '../reservations/booking-payment-snapshot';
import {
  ConfirmUnitDeactivationDto,
  UnitDeactivationPreviewDto,
  UnitDeactivationResultDto,
} from './dto/unit-deactivation.dto';
import {
  deactivationAssignmentsWhere,
  assertRemainingActiveUnits,
  deactivationConflict,
  lockPhysicalUnit,
  unavailableReplacementIds,
} from './unit-booking-safety';

const unitSelect = {
  id: true,
  code: true,
  name: true,
  status: true,
  accommodationTypeId: true,
  updatedAt: true,
  accommodationType: { select: { status: true, maxGuests: true } },
} satisfies Prisma.AccommodationUnitSelect;
const assignmentSelect = {
  id: true,
  startDate: true,
  endDate: true,
  reservationRequirement: {
    select: {
      accommodationTypeId: true,
      maxGuestsPerUnit: true,
      reservation: {
        select: {
          id: true,
          bookingReference: true,
          status: true,
          startDate: true,
          endDate: true,
          updatedAt: true,
        },
      },
    },
  },
  bookingPaymentRequest: {
    select: {
      id: true,
      reference: true,
      status: true,
      rejectionCode: true,
      checkoutHold: {
        select: { startDate: true, endDate: true, bookingSnapshot: true },
      },
    },
  },
} satisfies Prisma.ReservationUnitAssignmentSelect;
type Assignment = Prisma.ReservationUnitAssignmentGetPayload<{
  select: typeof assignmentSelect;
}>;
type Impact = UnitDeactivationPreviewDto['affectedReservations'][number];

@Injectable()
export class UnitDeactivationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cache: CatalogCacheService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async preview(id: string): Promise<UnitDeactivationPreviewDto> {
    return this.prisma.$transaction(
      async (tx) => this.buildPreview(tx, await this.load(tx, id)),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: 10_000,
      },
    );
  }

  async confirm(
    actor: AccessTokenPayload,
    id: string,
    dto: ConfirmUnitDeactivationDto,
    context: SessionContext,
  ): Promise<UnitDeactivationResultDto> {
    try {
      return await this.cache.afterCommit(['accommodations'], () =>
        this.prisma.$transaction(
          async (tx) => {
            // Match owner -> availability/type -> sorted unit ordering in booking.
            // Discover owners without locks, then reject any changed impact set after locking.
            const initial = await this.load(tx, id);
            const ownerKeys = initial.rows.flatMap((row) =>
              row.reservationRequirement
                ? [`reservation:${row.reservationRequirement.reservation.id}`]
                : row.bookingPaymentRequest
                  ? [`booking-payment-request:${row.bookingPaymentRequest.id}`]
                  : [],
            );
            for (const key of [...new Set(ownerKeys)].sort())
              await this.lock(tx, key);
            await this.lock(
              tx,
              `accommodation-type:${initial.unit.accommodationTypeId}`,
            );
            const ids = [
              id,
              ...dto.replacements.map((row) => row.replacementUnitId),
            ];
            for (const unitId of [...new Set(ids)].sort())
              await lockPhysicalUnit(tx, unitId);
            const current = await this.load(tx, id);
            if (
              this.token(current) !== dto.previewToken ||
              this.token(initial) !== this.token(current)
            )
              throw deactivationConflict(
                'STALE_PREVIEW',
                'Bookings or the unit changed. Refresh the deactivation preview',
              );
            if (
              current.occupancy ||
              current.rows.some(
                (row) =>
                  row.reservationRequirement?.reservation.status ===
                  'CHECKED_IN',
              )
            )
              throw deactivationConflict(
                'CHECKED_IN',
                'Record guest departure before deactivating an occupied unit',
              );
            if (
              dto.replacements.length !== current.rows.length ||
              current.rows.some(
                (row) =>
                  !dto.replacements.some(
                    (item) => item.assignmentId === row.id,
                  ),
              )
            )
              throw deactivationConflict(
                'UNRESOLVED_ASSIGNMENTS',
                'Provide exactly one replacement for every affected assignment',
                current.rows.map((row) => row.id),
              );
            try {
              await assertRemainingActiveUnits(
                tx,
                id,
                current.unit.accommodationTypeId,
                current.unit.accommodationType.status,
              );
            } catch (error) {
              if (error instanceof BadRequestException)
                throw deactivationConflict(
                  'CATALOG_CAPACITY_REQUIRED',
                  error.message,
                );
              throw error;
            }
            const replacements = await tx.accommodationUnit.findMany({
              where: {
                id: {
                  in: dto.replacements.map((row) => row.replacementUnitId),
                },
              },
              select: unitSelect,
            });
            const approved: Array<{ row: Assignment; unitId: string }> = [];
            for (const row of current.rows) {
              const impact = this.impact(row, current.unit.accommodationTypeId);
              if (impact.blocker)
                throw deactivationConflict(
                  impact.blocker,
                  'This assignment needs manual resolution before deactivation',
                  [row.id],
                );
              const selected = dto.replacements.find(
                (item) => item.assignmentId === row.id,
              )!;
              const replacement = replacements.find(
                (item) => item.id === selected.replacementUnitId,
              );
              if (
                !replacement ||
                replacement.id === id ||
                replacement.status !== 'ACTIVE' ||
                replacement.accommodationTypeId !==
                  current.unit.accommodationTypeId ||
                replacement.accommodationType.maxGuests <
                  impact.requiredCapacity
              )
                throw deactivationConflict(
                  'INVALID_REPLACEMENT',
                  'Replacement must be active, have sufficient capacity and match the accommodation type',
                  [row.id],
                );
              const unavailable = await unavailableReplacementIds(
                tx,
                current.unit.accommodationTypeId,
                [replacement.id],
                row.startDate,
                row.endDate,
              );
              if (
                unavailable.has(replacement.id) ||
                approved.some(
                  (item) =>
                    item.unitId === replacement.id && overlaps(item.row, row),
                )
              )
                throw deactivationConflict(
                  'REPLACEMENT_UNAVAILABLE',
                  'Replacement is occupied, held or assigned for overlapping dates',
                  [row.id],
                );
              approved.push({ row, unitId: replacement.id });
            }
            const result: UnitDeactivationResultDto = {
              unitId: id,
              status: 'INACTIVE',
              replacements: [],
            };
            for (const { row, unitId } of approved) {
              // Preserve assignment identity, ownership, range and blocking protection.
              await tx.reservationUnitAssignment.update({
                where: { id: row.id },
                data: { accommodationUnitId: unitId },
              });
              const impact = this.impact(row, current.unit.accommodationTypeId);
              result.replacements.push({
                assignmentId: row.id,
                originalUnitId: id,
                replacementUnitId: unitId,
                bookingReference: impact.bookingReference,
                paymentRequestReference: impact.paymentRequestReference,
              });
              await this.audit.record(
                {
                  actorUserId: actor.sub,
                  action: row.reservationRequirement
                    ? 'RESERVATION_UNITS_ASSIGNED'
                    : 'booking_payment_request.units_reassigned',
                  targetType: row.reservationRequirement
                    ? 'RESERVATION'
                    : 'BOOKING_PAYMENT_REQUEST',
                  targetId:
                    impact.reservationId ??
                    impact.paymentRequestId ??
                    undefined,
                  details: {
                    originalUnitId: id,
                    replacementUnitId: unitId,
                    assignmentId: row.id,
                    bookingReference: impact.bookingReference,
                    paymentRequestReference: impact.paymentRequestReference,
                    reason: 'UNIT_DEACTIVATION',
                  },
                  context,
                },
                tx,
              );
              await this.notifications?.publish(tx, {
                actorUserId: actor.sub,
                action: row.reservationRequirement
                  ? 'RESERVATION_UNITS_ASSIGNED'
                  : 'booking_payment_request.units_reassigned',
                targetType: row.reservationRequirement
                  ? 'RESERVATION'
                  : 'BOOKING_PAYMENT_REQUEST',
                targetId:
                  impact.reservationId ?? impact.paymentRequestId ?? undefined,
                details: {
                  originalUnitId: id,
                  replacementUnitId: unitId,
                  assignmentId: row.id,
                  bookingReference: impact.bookingReference,
                  paymentRequestReference: impact.paymentRequestReference,
                  reason: 'UNIT_DEACTIVATION',
                },
              });
            }
            await tx.accommodationUnit.update({
              where: { id },
              data: { status: 'INACTIVE' },
            });
            await this.audit.record(
              {
                actorUserId: actor.sub,
                action: 'ACCOMMODATION_UNIT_DEACTIVATED',
                targetType: 'ACCOMMODATION_UNIT',
                targetId: id,
                details: {
                  originalUnitId: id,
                  beforeStatus: current.unit.status,
                  reason: dto.reason,
                  replacements: result.replacements,
                },
                context,
              },
              tx,
            );
            return result;
          },
          { timeout: 15_000 },
        ),
      );
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        ['P2002', 'P2004', 'P2034'].includes(String(error.code))
      )
        throw deactivationConflict(
          'BOOKING_CONFLICT',
          'Inventory changed during confirmation. Refresh the preview and try again',
        );
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException({
        statusCode: 500,
        error: 'Internal Server Error',
        code: 'DEACTIVATION_FAILED',
        message:
          'Deactivation could not be saved. Refresh the preview before retrying',
      });
    }
  }

  private async load(tx: Prisma.TransactionClient, id: string) {
    const unit = await tx.accommodationUnit.findUnique({
      where: { id },
      select: unitSelect,
    });
    if (!unit) throw new NotFoundException('Accommodation unit not found');
    const rows = await tx.reservationUnitAssignment.findMany({
      where: deactivationAssignmentsWhere(id),
      select: assignmentSelect,
      orderBy: { id: 'asc' },
    });
    const occupancy = await tx.reservationUnitOccupancy.findUnique({
      where: { accommodationUnitId: id },
      select: { reservationId: true },
    });
    return { unit, rows, occupancy };
  }

  private token(state: Awaited<ReturnType<UnitDeactivationService['load']>>) {
    return createHash('sha256').update(JSON.stringify(state)).digest('hex');
  }

  private impact(row: Assignment, typeId: string): Impact {
    const reservation = row.reservationRequirement?.reservation;
    const request = row.bookingPaymentRequest;
    let requiredCapacity = row.reservationRequirement?.maxGuestsPerUnit ?? 0;
    let invalid = !reservation && !request;
    if (request) {
      const snapshot = bookingPaymentSnapshotSchema.safeParse(
        request.checkoutHold.bookingSnapshot,
      );
      const requirement = snapshot.success
        ? snapshot.data.package.accommodationRequirements.find(
            (item) => item.accommodationTypeId === typeId,
          )
        : undefined;
      requiredCapacity = requirement?.maxGuestsPerUnit ?? 0;
      invalid =
        !requirement ||
        request.status !== 'PENDING_REVIEW' ||
        request.rejectionCode !== null;
    }
    if (reservation)
      invalid =
        !['CONFIRMED', 'CHECKED_IN'].includes(reservation.status) ||
        row.reservationRequirement?.accommodationTypeId !== typeId;
    const owner = reservation ?? request;
    const ownerDates = reservation
      ? { startDate: reservation.startDate, endDate: reservation.endDate }
      : request
        ? {
            startDate: request.checkoutHold.startDate,
            endDate: request.checkoutHold.endDate,
          }
        : null;
    if (
      ownerDates &&
      (ownerDates.startDate.getTime() !== row.startDate.getTime() ||
        ownerDates.endDate.getTime() !== row.endDate.getTime())
    )
      invalid = true;
    return {
      assignmentId: row.id,
      kind: reservation ? 'RESERVATION' : 'PAYMENT_REQUEST',
      reservationId: reservation?.id ?? null,
      bookingReference: reservation?.bookingReference ?? null,
      paymentRequestId: request?.id ?? null,
      paymentRequestReference: request?.reference ?? null,
      status: owner?.status ?? 'UNKNOWN',
      startDate: row.startDate.toISOString().slice(0, 10),
      endDate: row.endDate.toISOString().slice(0, 10),
      requiredCapacity,
      suggestedReplacement: null,
      blocker:
        reservation?.status === 'CHECKED_IN'
          ? 'CHECKED_IN'
          : invalid
            ? 'INVALID_ASSIGNMENT'
            : null,
    };
  }

  private async buildPreview(
    tx: Prisma.TransactionClient,
    state: Awaited<ReturnType<UnitDeactivationService['load']>>,
  ): Promise<UnitDeactivationPreviewDto> {
    const { unit, rows, occupancy } = state;
    const candidates = await tx.accommodationUnit.findMany({
      where: {
        id: { not: unit.id },
        accommodationTypeId: unit.accommodationTypeId,
        status: 'ACTIVE',
      },
      select: unitSelect,
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    const planned: Array<{ row: Assignment; unitId: string }> = [];
    const impacts: Impact[] = [];
    for (const row of [...rows].sort(
      (a, b) =>
        a.startDate.getTime() - b.startDate.getTime() ||
        a.id.localeCompare(b.id),
    )) {
      const impact = this.impact(row, unit.accommodationTypeId);
      if (!impact.blocker) {
        const unavailable = await unavailableReplacementIds(
          tx,
          unit.accommodationTypeId,
          candidates.map((item) => item.id),
          row.startDate,
          row.endDate,
        );
        const replacement = candidates.find(
          (item) =>
            item.accommodationType.maxGuests >= impact.requiredCapacity &&
            !unavailable.has(item.id) &&
            !planned.some(
              (choice) =>
                choice.unitId === item.id && overlaps(choice.row, row),
            ),
        );
        if (replacement) {
          impact.suggestedReplacement = {
            id: replacement.id,
            code: replacement.code,
            name: replacement.name,
          };
          planned.push({ row, unitId: replacement.id });
        } else impact.blocker = 'NO_COMPATIBLE_REPLACEMENT';
      }
      impacts.push(impact);
    }
    let catalogBlocker: string | null = null;
    try {
      await assertRemainingActiveUnits(
        tx,
        unit.id,
        unit.accommodationTypeId,
        unit.accommodationType.status,
      );
    } catch (error) {
      if (error instanceof BadRequestException) catalogBlocker = error.message;
      else throw error;
    }
    const unresolvedAssignmentIds = impacts
      .filter((item) => item.blocker)
      .map((item) => item.assignmentId);
    const hasCheckedInOccupant =
      Boolean(occupancy) ||
      impacts.some((item) => item.blocker === 'CHECKED_IN');
    return {
      unit: {
        id: unit.id,
        code: unit.code,
        name: unit.name,
        status: unit.status,
        accommodationTypeId: unit.accommodationTypeId,
      },
      previewToken: this.token(state),
      hasCheckedInOccupant,
      affectedReservations: impacts.filter(
        (item) => item.kind === 'RESERVATION',
      ),
      validPaymentRequestHolds: impacts.filter(
        (item) => item.kind === 'PAYMENT_REQUEST',
      ),
      unresolvedAssignmentIds,
      catalogBlocker,
      canDeactivate:
        !hasCheckedInOccupant &&
        !unresolvedAssignmentIds.length &&
        !catalogBlocker,
    };
  }

  private async lock(tx: Prisma.TransactionClient, key: string) {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text AS lock`,
    );
  }
}

function overlaps(
  a: { startDate: Date; endDate: Date },
  b: { startDate: Date; endDate: Date },
) {
  return a.startDate < b.endDate && a.endDate > b.startDate;
}
