import { bookingFinancialSelect } from '../payments/payment-summary';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  blockingUnitAssignmentsWhere,
  findOverdueOccupiedUnits,
} from './unit-occupancy';
import { Optional, Injectable } from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import {
  AccommodationUnitStatus,
  ReservationStatus,
} from '../generated/prisma/enums';
import {
  calculatePaymentSummary,
  paymentSummaryPaymentsSelect,
} from '../payments/payment-summary';

const confirmationSelect = {
  id: true,
  status: true,
  packageType: true,
  startDate: true,
  endDate: true,
  ...bookingFinancialSelect,
  totalAmount: true,
  requiredDepositAmount: true,
  payments: { select: paymentSummaryPaymentsSelect },
  accommodationRequirements: {
    select: {
      id: true,
      accommodationTypeId: true,
      accommodationTypeName: true,
      quantity: true,
      unitAssignments: {
        select: {
          id: true,
          accommodationUnitId: true,
          accommodationUnit: {
            select: {
              accommodationTypeId: true,
              status: true,
            },
          },
        },
      },
    },
    orderBy: { accommodationTypeId: 'asc' as const },
  },
} satisfies Prisma.ReservationSelect;

export type ReservationConfirmationOutcome =
  | { state: 'NOT_ELIGIBLE' | 'ALREADY_FINALIZED' }
  | { state: 'CONFIRMED' }
  | { state: 'AWAITING_UNIT_ASSIGNMENT'; accommodationTypeNames: string[] };

@Injectable()
export class ReservationConfirmationService {
  constructor(
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async evaluate(
    transaction: Prisma.TransactionClient,
    reservationId: string,
    actor: AccessTokenPayload,
    context: SessionContext,
  ): Promise<ReservationConfirmationOutcome> {
    await this.lockReservation(transaction, reservationId);
    const reservation = await transaction.reservation.findUnique({
      where: { id: reservationId },
      select: confirmationSelect,
    });
    if (!reservation || reservation.status !== ReservationStatus.PENDING) {
      return { state: 'ALREADY_FINALIZED' };
    }
    const netPaidAmount =
      calculatePaymentSummary(reservation).availablePaidAmount;
    if (netPaidAmount.lessThan(reservation.requiredDepositAmount)) {
      return { state: 'NOT_ELIGIBLE' };
    }

    if (reservation.accommodationRequirements.length > 0) {
      const assignment = await this.assignMissingUnits(
        transaction,
        reservation,
      );
      if (!assignment.completed) {
        const accommodationTypeNames = assignment.accommodationTypeNames;
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'reservation.auto_confirmation_blocked',
            targetType: 'RESERVATION',
            targetId: reservationId,
            details: {
              reason: 'INSUFFICIENT_AVAILABLE_UNITS',
              accommodationTypeNames,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'reservation.auto_confirmation_blocked',
          targetType: 'RESERVATION',
          targetId: reservationId,
          details: {
            reason: 'INSUFFICIENT_AVAILABLE_UNITS',
            accommodationTypeNames,
          },
        });
        return { state: 'AWAITING_UNIT_ASSIGNMENT', accommodationTypeNames };
      }
    }

    const confirmedAt = new Date();
    await transaction.reservation.update({
      where: { id: reservationId },
      data: { status: ReservationStatus.CONFIRMED, confirmedAt },
    });
    await this.audit.record(
      {
        actorUserId: actor.sub,
        action: 'reservation.auto_confirmed',
        targetType: 'RESERVATION',
        targetId: reservationId,
        details: {
          requiredDepositAmount: reservation.requiredDepositAmount.toFixed(2),
          netPaidAmount: netPaidAmount.toFixed(2),
        },
        context,
      },
      transaction,
    );
    await this.notifications?.publish(transaction, {
      actorUserId: actor.sub,
      action: 'reservation.auto_confirmed',
      targetType: 'RESERVATION',
      targetId: reservationId,
      details: {
        requiredDepositAmount: reservation.requiredDepositAmount.toFixed(2),
        netPaidAmount: netPaidAmount.toFixed(2),
      },
    });
    return { state: 'CONFIRMED' };
  }

  private async assignMissingUnits(
    transaction: Prisma.TransactionClient,
    reservation: Prisma.ReservationGetPayload<{
      select: typeof confirmationSelect;
    }>,
  ): Promise<
    | { completed: true; unitIds: string[] }
    | { completed: false; accommodationTypeNames: string[] }
  > {
    const typeIds = reservation.accommodationRequirements.map(
      ({ accommodationTypeId }) => accommodationTypeId,
    );
    let candidates = await transaction.accommodationUnit.findMany({
      where: {
        accommodationTypeId: { in: typeIds },
        status: AccommodationUnitStatus.ACTIVE,
      },
      select: { id: true, code: true, accommodationTypeId: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    for (const unitId of candidates.map(({ id }) => id).sort()) {
      await this.lockUnit(transaction, unitId);
    }

    candidates = await transaction.accommodationUnit.findMany({
      where: {
        id: { in: candidates.map((item) => item.id) },
        accommodationTypeId: { in: typeIds },
        status: AccommodationUnitStatus.ACTIVE,
      },
      select: { id: true, code: true, accommodationTypeId: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    const overlaps = await transaction.reservationUnitAssignment.findMany({
      where: blockingUnitAssignmentsWhere(
        candidates.map(({ id }) => id),
        reservation.startDate,
        reservation.endDate,
        reservation.id,
      ),
      select: { accommodationUnitId: true },
    });
    const unavailableIds = new Set(
      overlaps.map(({ accommodationUnitId }) => accommodationUnitId),
    );
    const overdue = await findOverdueOccupiedUnits(transaction, typeIds);
    overdue.forEach((row) => unavailableIds.add(row.accommodationUnitId));
    const newAssignments: Array<{
      reservationRequirementId: string;
      accommodationUnitId: string;
      startDate: Date;
      endDate: Date;
      blocksAvailability: boolean;
    }> = [];
    const invalidAssignmentIds: string[] = [];
    const usedIds = new Set<string>();

    for (const requirement of reservation.accommodationRequirements) {
      const validExistingIds = requirement.unitAssignments
        .filter(
          ({ accommodationUnitId, accommodationUnit }) =>
            accommodationUnit.status === AccommodationUnitStatus.ACTIVE &&
            accommodationUnit.accommodationTypeId ===
              requirement.accommodationTypeId &&
            !unavailableIds.has(accommodationUnitId),
        )
        .map(({ accommodationUnitId }) => accommodationUnitId);
      invalidAssignmentIds.push(
        ...requirement.unitAssignments
          .filter(
            ({ accommodationUnitId }) =>
              !validExistingIds.includes(accommodationUnitId),
          )
          .map(({ id }) => id),
      );
      validExistingIds.forEach((id) => usedIds.add(id));
      const missing = requirement.quantity - validExistingIds.length;
      if (missing <= 0) continue;

      const available = candidates
        .filter(
          ({ id, accommodationTypeId }) =>
            accommodationTypeId === requirement.accommodationTypeId &&
            !unavailableIds.has(id) &&
            !usedIds.has(id),
        )
        .slice(0, missing);
      if (available.length < missing) {
        return {
          completed: false,
          accommodationTypeNames: [requirement.accommodationTypeName],
        };
      }
      for (const unit of available) {
        usedIds.add(unit.id);
        newAssignments.push({
          reservationRequirementId: requirement.id,
          accommodationUnitId: unit.id,
          startDate: reservation.startDate,
          endDate: reservation.endDate,
          blocksAvailability: true,
        });
      }
    }

    if (invalidAssignmentIds.length > 0) {
      await transaction.reservationUnitAssignment.deleteMany({
        where: { id: { in: invalidAssignmentIds } },
      });
    }
    if (newAssignments.length > 0) {
      await transaction.reservationUnitAssignment.createMany({
        data: newAssignments,
      });
    }
    return {
      completed: true,
      unitIds: newAssignments.map(
        ({ accommodationUnitId }) => accommodationUnitId,
      ),
    };
  }

  private async lockReservation(
    transaction: Prisma.TransactionClient,
    reservationId: string,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${reservationId}`}, 0))::text AS lock`,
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
}
