import type { Prisma } from '../generated/prisma/client';
import { findOverdueOccupiedUnits } from './unit-occupancy';
describe('Overdue physical unit occupancy', () => {
  it('uses saved departure instants for both package kinds, retaining overdue units independent of booked ranges', async () => {
    const db = {
      reservationUnitOccupancy: {
        findMany: jest.fn().mockResolvedValue([
          {
            accommodationUnitId: 'day',
            accommodationUnit: {
              accommodationTypeId: 'cottage',
              status: 'ACTIVE',
            },
            reservation: {
              packageType: 'DAY_TOUR',
              startDate: new Date('2026-09-05T00:00:00Z'),
              endDate: new Date('2026-09-06T00:00:00Z'),
              checkInTime: '08:00',
              checkOutTime: '17:00',
            },
          },
          {
            accommodationUnitId: 'night',
            accommodationUnit: {
              accommodationTypeId: 'room',
              status: 'ACTIVE',
            },
            reservation: {
              packageType: 'OVERNIGHT',
              startDate: new Date('2026-09-04T00:00:00Z'),
              endDate: new Date('2026-09-05T00:00:00Z'),
              checkInTime: '14:00',
              checkOutTime: '12:00',
            },
          },
        ]),
      },
    };
    const database = db as unknown as Prisma.TransactionClient;
    expect(
      (
        await findOverdueOccupiedUnits(
          database,
          ['cottage', 'room'],
          new Date('2026-09-05T08:59:59Z'),
        )
      ).map((row) => row.accommodationUnitId),
    ).toEqual(['night']);
    expect(
      (
        await findOverdueOccupiedUnits(
          database,
          ['cottage', 'room'],
          new Date('2026-09-05T09:00:00Z'),
        )
      ).map((row) => row.accommodationUnitId),
    ).toEqual(['day', 'night']);
    expect(db.reservationUnitOccupancy.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          accommodationUnit: {
            accommodationTypeId: { in: ['cottage', 'room'] },
          },
          reservation: { status: 'CHECKED_IN' },
        },
      }),
    );
  });
});
