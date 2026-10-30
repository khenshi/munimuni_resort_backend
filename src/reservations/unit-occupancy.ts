import type { Prisma } from '../generated/prisma/client';
import { toStaySchedule } from './stay-schedule';

// Regular scheduled stays are already counted by reservation requirements.
// Overdue physical occupation adds blocking beyond those saved date ranges.
export async function findOverdueOccupiedUnits(
  database: Pick<Prisma.TransactionClient, 'reservationUnitOccupancy'>,
  typeIds: string[],
  now = new Date(),
) {
  if (!typeIds.length) return [];
  const rows = await database.reservationUnitOccupancy.findMany({
    where: {
      accommodationUnit: { accommodationTypeId: { in: typeIds } },
      reservation: { status: 'CHECKED_IN' },
    },
    select: {
      accommodationUnitId: true,
      accommodationUnit: {
        select: { accommodationTypeId: true, status: true },
      },
      reservation: {
        select: {
          startDate: true,
          endDate: true,
          packageType: true,
          checkInTime: true,
          checkOutTime: true,
        },
      },
    },
  });
  return rows.filter((row) => {
    const record = row.reservation;
    const schedule = toStaySchedule(
      record.packageType,
      record.startDate.toISOString().slice(0, 10),
      record.endDate.toISOString().slice(0, 10),
      { checkInTime: record.checkInTime, checkOutTime: record.checkOutTime },
    );
    return now.getTime() >= Date.parse(schedule.scheduledCheckOutAt);
  });
}

// Shared scheduled-inventory rule for booking, reassignment and deactivation.
export function blockingUnitAssignmentsWhere(
  unitIds: string[],
  startDate: Date,
  endDate: Date,
  excludeReservationId?: string,
): Prisma.ReservationUnitAssignmentWhereInput {
  return {
    accommodationUnitId: { in: unitIds },
    blocksAvailability: true,
    startDate: { lt: endDate },
    endDate: { gt: startDate },
    ...(excludeReservationId
      ? {
          OR: [
            {
              reservationRequirement: {
                reservationId: { not: excludeReservationId },
              },
            },
            { bookingPaymentRequestId: { not: null } },
            { checkoutHoldId: { not: null } },
            { bookingChangeId: { not: null } },
          ],
        }
      : {}),
  };
}
