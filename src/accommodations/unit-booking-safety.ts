import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {
  blockingUnitAssignmentsWhere,
  findOverdueOccupiedUnits,
} from '../reservations/unit-occupancy';

export async function lockPhysicalUnit(
  tx: Prisma.TransactionClient,
  id: string,
) {
  await tx.$queryRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${id}`}, 0))::text AS lock`,
  );
}

export function deactivationConflict(
  code: string,
  message: string,
  assignmentIds: string[] = [],
) {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    code,
    assignmentIds,
  });
}

// Same blocking flag/range and overdue-occupancy rules used by booking.
export async function unavailableReplacementIds(
  tx: Prisma.TransactionClient,
  typeId: string,
  unitIds: string[],
  startDate: Date,
  endDate: Date,
) {
  const overlap = await tx.reservationUnitAssignment.findMany({
    where: blockingUnitAssignmentsWhere(unitIds, startDate, endDate),
    select: { accommodationUnitId: true },
  });
  const overdue = await findOverdueOccupiedUnits(tx, [typeId]);
  return new Set(
    [...overlap, ...overdue].map((row) => row.accommodationUnitId),
  );
}

export async function assertUnitHasNoBlockingBookings(
  tx: Prisma.TransactionClient,
  id: string,
) {
  const [assignment, occupancy] = await Promise.all([
    tx.reservationUnitAssignment.findFirst({
      where: deactivationAssignmentsWhere(id),
      select: { id: true },
    }),
    tx.reservationUnitOccupancy.findUnique({
      where: { accommodationUnitId: id },
      select: { accommodationUnitId: true },
    }),
  ]);
  if (assignment || occupancy)
    throw deactivationConflict(
      'DEACTIVATION_REQUIRES_REVIEW',
      'Preview and resolve bookings before removing this unit from service',
      assignment ? [assignment.id] : [],
    );
}

// Preserve existing catalog protection in both status-update paths.
export async function assertRemainingActiveUnits(
  tx: Prisma.TransactionClient,
  id: string,
  typeId: string,
  typeStatus: string,
) {
  if (typeStatus !== 'ACTIVE') return;
  const remaining = await tx.accommodationUnit.count({
    where: { accommodationTypeId: typeId, status: 'ACTIVE', id: { not: id } },
  });
  if (remaining === 0)
    throw new BadRequestException(
      'An active accommodation type must retain at least one active unit',
    );
  const requirement = await tx.packageAccommodationRequirement.aggregate({
    where: { accommodationTypeId: typeId, package: { status: 'ACTIVE' } },
    _max: { quantity: true },
  });
  if (remaining < (requirement._max.quantity ?? 0))
    throw new BadRequestException(
      'Active packages require more usable units of this accommodation type',
    );
}

// Checkout retains historical blocking ranges; only live bookings, live review
// holds, or future blocking ranges need resolution. Never expire records in preview.
export function deactivationAssignmentsWhere(
  id: string,
): Prisma.ReservationUnitAssignmentWhereInput {
  const today = new Date(
    new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10) +
      'T00:00:00.000Z',
  );
  return {
    accommodationUnitId: id,
    blocksAvailability: true,
    OR: [
      {
        reservationRequirement: {
          reservation: {
            status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
          },
        },
      },
      { bookingPaymentRequest: { status: 'PENDING_REVIEW' } },
      { endDate: { gt: today } },
    ],
  };
}
