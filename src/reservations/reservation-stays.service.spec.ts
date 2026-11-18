import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { ReservationManagementService } from './reservation-management.service';
import type { HousekeepingService } from '../housekeeping/housekeeping.service';
import { ReservationStaysService } from './reservation-stays.service';

const id = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const unitId = 'b0c88b2c-4478-45a8-b504-f90f0969a5e1';
const typeId = 'b5596fd7-49a4-470f-89c2-34f791f1998d';
const actor = { sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c' } as never;
function baseRecord() {
  return {
    id,
    status: 'CONFIRMED',
    changes: [] as Array<{ status: string }>,
    packageType: 'DAY_TOUR',
    startDate: new Date('2026-09-05T00:00:00Z'),
    endDate: new Date('2026-09-06T00:00:00Z'),
    checkInTime: '08:00',
    checkOutTime: '17:00',
    guestCount: 2,
    totalAmount: new Prisma.Decimal('1200.00'),
    additionalCharges: [] as Array<{ subtotal: Prisma.Decimal }>,
    financialAdjustments: [] as Array<{ amount: Prisma.Decimal }>,
    settlements: [] as Array<{
      agreedAmount: Prisma.Decimal;
      refunds: Array<{ amount: Prisma.Decimal; voidedAt: Date | null }>;
    }>,
    payments: [
      {
        amount: new Prisma.Decimal('1200.00'),
        voidedAt: null as Date | null,
        refunds: [] as Array<{ amount: Prisma.Decimal; voidedAt: Date | null }>,
      },
    ],
    _count: { occupants: 2 },
    accommodationRequirements: [] as Array<{
      accommodationTypeId: string;
      quantity: number;
      unitAssignments: Array<{
        accommodationUnitId: string;
        blocksAvailability: boolean;
        startDate: Date;
        endDate: Date;
        accommodationUnit: { status: string; accommodationTypeId: string };
      }>;
    }>,
  };
}

describe('Reservation stay actions (mocked persistence)', () => {
  let record = baseRecord();
  const tx = {
    equipmentRental: { findMany: jest.fn() },
    equipmentRentalCharge: { aggregate: jest.fn() },
    reservation: { findUnique: jest.fn(), update: jest.fn() },
    reservationUnitOccupancy: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    reservationUnitAssignment: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
    },
    housekeepingTask: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() },
    management = { findOne: jest.fn() },
    housekeeping = {
      createCheckoutTasks: jest.fn(),
      roomMaterialCheckInPreview: jest.fn(),
      issueRoomMaterialsAtCheckIn: jest.fn(),
      inspectRoomMaterialsAtCheckout: jest.fn(),
    };
  const notifications = { publish: jest.fn().mockResolvedValue(undefined) };
  const service = new ReservationStaysService(
    tx as unknown as PrismaService,
    audit as unknown as AuditService,
    management as unknown as ReservationManagementService,
    housekeeping as unknown as HousekeepingService,
    notifications as unknown as NotificationPublisherService,
  );
  it.each([
    {
      quantity: 1,
      returnedQuantity: 0,
      status: 'ISSUED',
      charges: [{ amount: new Prisma.Decimal('50') }],
      payments: [{ amount: new Prisma.Decimal('50'), voidedAt: null }],
      blocker: 'RENTAL_ITEMS_OUTSTANDING',
    },
    {
      quantity: 1,
      returnedQuantity: 1,
      status: 'RETURNED',
      charges: [{ amount: new Prisma.Decimal('70') }],
      payments: [{ amount: new Prisma.Decimal('50'), voidedAt: null }],
      blocker: 'RENTAL_PAYMENT_DUE',
    },
    {
      quantity: 1,
      returnedQuantity: 1,
      status: 'RETURNED',
      charges: [{ amount: new Prisma.Decimal('50') }],
      payments: [{ amount: new Prisma.Decimal('50'), voidedAt: new Date() }],
      blocker: 'RENTAL_PAYMENT_DUE',
    },
  ])(
    'blocks readiness and departure for $blocker without releasing occupancy',
    async ({ blocker, ...rental }) => {
      record.status = 'CHECKED_IN';
      tx.equipmentRental.findMany.mockResolvedValue([rental]);
      expect((await service.readiness(id)).checkOut).toMatchObject({
        eligible: false,
        blockers: [blocker],
      });
      await expect(service.checkOut(actor, id, {})).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(tx.reservationUnitOccupancy.deleteMany).not.toHaveBeenCalled();
      expect(tx.reservation.update).not.toHaveBeenCalled();
    },
  );
  it('permits checkout after equipment and the independent rental balance are cleared', async () => {
    record.status = 'CHECKED_IN';
    tx.equipmentRental.findMany.mockResolvedValue([
      {
        status: 'RETURNED',
        quantity: 1,
        returnedQuantity: 1,
        charges: [{ amount: new Prisma.Decimal('50') }],
        payments: [{ amount: new Prisma.Decimal('50'), voidedAt: null }],
      },
    ]);
    expect((await service.readiness(id)).checkOut.eligible).toBe(true);
    await service.checkOut(actor, id, {});
    expect(tx.reservationUnitOccupancy.deleteMany).toHaveBeenCalled();
  });
  it('blocks checkout while an agreed refund is awaiting payout', async () => {
    record.status = 'CHECKED_IN';
    record.payments[0].amount = new Prisma.Decimal('1300');
    record.settlements = [
      { agreedAmount: new Prisma.Decimal('100'), refunds: [] },
    ];
    expect((await service.readiness(id)).checkOut.blockers).toContain(
      'REFUND_PAYOUT_DUE',
    );
    await expect(service.checkOut(actor, id, {})).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.reservation.update).not.toHaveBeenCalled();
  });
  it('blocks check-in while an amendment refund is awaiting payout', async () => {
    record.payments[0].amount = new Prisma.Decimal('1300');
    record.settlements = [
      { agreedAmount: new Prisma.Decimal('100'), refunds: [] },
    ];
    expect((await service.readiness(id)).checkIn.blockers).toContain(
      'REFUND_PAYOUT_DUE',
    );
  });
  it('snapshots booking adjustments and rental charges exactly once at checkout', async () => {
    record.status = 'CHECKED_IN';
    record.financialAdjustments = [{ amount: new Prisma.Decimal('200') }];
    record.payments[0].amount = new Prisma.Decimal('1400');
    tx.equipmentRentalCharge.aggregate.mockResolvedValue({
      _sum: { amount: new Prisma.Decimal('300') },
    });
    await service.checkOut(actor, id, {});
    expect(tx.reservation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          completedBookingSales: new Prisma.Decimal('1400'),
          completedRentalSales: new Prisma.Decimal('300'),
        }) as unknown,
      }),
    );
    record.payments[0].voidedAt = new Date();
    await service.checkOut(actor, id, {});
    expect(tx.reservation.update).toHaveBeenCalledTimes(1);
  });
  function withRoom() {
    record.packageType = 'OVERNIGHT';
    record.checkInTime = '14:00';
    record.checkOutTime = '12:00';
    record.endDate = new Date('2026-09-07T00:00:00Z');
    record.accommodationRequirements = [
      {
        accommodationTypeId: typeId,
        quantity: 1,
        unitAssignments: [
          {
            accommodationUnitId: unitId,
            blocksAvailability: true,
            startDate: record.startDate,
            endDate: record.endDate,
            accommodationUnit: {
              status: 'ACTIVE',
              accommodationTypeId: typeId,
            },
          },
        ],
      },
    ];
    jest.setSystemTime(new Date('2026-09-05T06:00:00Z'));
  }
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-09-05T00:00:00Z') });
    jest.resetAllMocks();
    record = baseRecord();
    tx.equipmentRentalCharge.aggregate.mockResolvedValue({
      _sum: { amount: null },
    });
    tx.equipmentRental.findMany.mockResolvedValue([]);
    tx.reservation.findUnique.mockImplementation(() => Promise.resolve(record));
    tx.reservation.update.mockImplementation(
      ({ data }: { data: { status: string } }) => {
        record = { ...record, status: data.status };
        return Promise.resolve(record);
      },
    );
    tx.reservationUnitOccupancy.findFirst.mockResolvedValue(null);
    tx.reservationUnitOccupancy.findMany.mockResolvedValue([]);
    tx.reservationUnitAssignment.findFirst.mockResolvedValue(null);
    tx.housekeepingTask.findFirst.mockResolvedValue(null);
    housekeeping.roomMaterialCheckInPreview.mockResolvedValue({
      rooms: [],
      inspectionComplete: true,
    });
    management.findOne.mockImplementation(() =>
      Promise.resolve({ status: record.status }),
    );
    // Serialize simulated transactions; actual PostgreSQL concurrency is a rollout check.
    let sequence = Promise.resolve();
    tx.$transaction.mockImplementation(
      (operation: (db: typeof tx) => Promise<unknown>) => {
        const result = sequence.then(() => operation(tx));
        sequence = result.then(
          () => undefined,
          () => undefined,
        );
        return result;
      },
    );
  });
  afterEach(() => jest.useRealTimers());
  it.each([
    ['PENDING', 'BOOKING_REQUEST_PENDING'],
    ['AWAITING_CONTACT', 'AWAITING_CONTACT'],
    ['AWAITING_PAYMENT', 'BOOKING_PAYMENT_PENDING'],
  ])('blocks arrival while a booking case is %s', async (status, blocker) => {
    record.changes = [{ status }];
    expect((await service.readiness(id)).checkIn.blockers).toContain(blocker);
    await expect(service.checkIn(actor, id, {})).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.reservation.update).not.toHaveBeenCalled();
    expect(tx.reservationUnitOccupancy.createMany).not.toHaveBeenCalled();
  });
  it('records a paid complete day tour at its exact arrival time without allocating units', async () => {
    await expect(service.checkIn(actor, id, {})).resolves.toEqual({
      status: 'CHECKED_IN',
    });
    expect(tx.reservation.update).toHaveBeenCalledWith({
      where: { id },
      data: {
        status: 'CHECKED_IN',
        checkedInAt: new Date('2026-09-05T00:00:00Z'),
        checkedInByUserId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
      },
    });
    expect(tx.reservationUnitOccupancy.createMany).not.toHaveBeenCalled();
    expect(notifications.publish).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'reservation.checked_in',
        targetId: id,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reservation.checked_in',
        details: {
          before: 'CONFIRMED',
          after: 'CHECKED_IN',
          checkedInAt: '2026-09-05T00:00:00.000Z',
        },
      }),
      tx,
    );
  });
  it('passes staff-edited room material quantities into check-in issuance', async () => {
    const roomMaterials = [
      {
        accommodationUnitId: unitId,
        lines: [{ materialId: 'material-1', quantity: '0' }],
      },
    ];
    await service.checkIn(actor, id, { roomMaterials });
    expect(housekeeping.issueRoomMaterialsAtCheckIn).toHaveBeenCalledWith(
      tx,
      id,
      [],
      actor,
      roomMaterials,
      {},
    );
  });
  it('creates physical occupancy for valid rooms and checks active/disjoint occupancy under sorted unit locks', async () => {
    withRoom();
    await service.checkIn(actor, id, {});
    expect(tx.reservationUnitOccupancy.createMany).toHaveBeenCalledWith({
      data: [
        {
          accommodationUnitId: unitId,
          reservationId: id,
          occupiedAt: new Date('2026-09-05T06:00:00Z'),
        },
      ],
    });
    expect(JSON.stringify(tx.$queryRaw.mock.calls)).toContain('FOR UPDATE');
    expect(tx.reservationUnitOccupancy.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          accommodationUnitId: { in: [unitId] },
          reservationId: { not: id },
        },
      }),
    );
  });
  it('allows check-in while warning about open housekeeping work', async () => {
    withRoom();
    tx.housekeepingTask.findFirst.mockResolvedValue({ id: 'open-task' });
    expect((await service.readiness(id)).checkIn).toMatchObject({
      eligible: true,
      blockers: [],
      warnings: ['HOUSEKEEPING_PENDING'],
    });
    await expect(service.checkIn(actor, id, {})).resolves.toEqual({
      status: 'CHECKED_IN',
    });
    expect(tx.reservationUnitOccupancy.createMany).toHaveBeenCalled();
  });
  it('requires cottage assignments for day tours too', async () => {
    withRoom();
    record.packageType = 'DAY_TOUR';
    record.checkInTime = '08:00';
    record.checkOutTime = '17:00';
    record.accommodationRequirements[0].unitAssignments = [];
    await expect(service.checkIn(actor, id, {})).rejects.toMatchObject({
      response: {
        blockers: expect.arrayContaining(['INVALID_ASSIGNMENTS']) as unknown,
      },
    });
    expect(tx.reservation.update).not.toHaveBeenCalled();
  });
  it.each([
    'before arrival',
    'at departure',
    'wrong date',
    'incomplete',
    'refunded',
    'voided',
    'cancelled',
  ])('rejects %s without state/occupancy/audit mutations', async (reason) => {
    if (reason === 'before arrival')
      jest.setSystemTime(new Date('2026-09-04T23:59:59Z'));
    if (reason === 'at departure')
      jest.setSystemTime(new Date('2026-09-05T09:00:00Z'));
    if (reason === 'wrong date')
      jest.setSystemTime(new Date('2026-09-06T00:00:00Z'));
    if (reason === 'incomplete') record._count.occupants = 1;
    if (reason === 'refunded')
      record.payments[0].refunds = [
        { amount: new Prisma.Decimal('1.00'), voidedAt: null },
      ];
    if (reason === 'voided') record.payments[0].voidedAt = new Date();
    if (reason === 'cancelled') record.status = 'CANCELLED';
    await expect(service.checkIn(actor, id, {})).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.reservation.update).not.toHaveBeenCalled();
    expect(tx.reservationUnitOccupancy.createMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('permits late overnight arrival on a later booked day, but not on the departure date', async () => {
    withRoom();
    jest.setSystemTime(new Date('2026-09-06T02:00:00Z'));
    expect((await service.readiness(id)).checkIn.eligible).toBe(true);
    jest.setSystemTime(new Date('2026-09-07T03:00:00Z'));
    expect((await service.readiness(id)).checkIn.blockers).toContain(
      'OUTSIDE_BOOKED_DATES',
    );
  });
  it.each([
    'inactive',
    'wrong type',
    'wrong dates',
    'nonblocking',
    'duplicate',
    'occupied',
    'overlap',
  ])('rejects %s physical assignments', async (reason) => {
    withRoom();
    const row = record.accommodationRequirements[0].unitAssignments[0];
    if (reason === 'inactive') row.accommodationUnit.status = 'MAINTENANCE';
    if (reason === 'wrong type')
      row.accommodationUnit.accommodationTypeId = 'another-type';
    if (reason === 'wrong dates')
      row.endDate = new Date('2026-09-08T00:00:00Z');
    if (reason === 'nonblocking') row.blocksAvailability = false;
    if (reason === 'duplicate')
      record.accommodationRequirements[0].unitAssignments.push(row);
    if (reason === 'occupied')
      tx.reservationUnitOccupancy.findFirst.mockResolvedValue({
        accommodationUnitId: unitId,
      });
    if (reason === 'overlap')
      tx.reservationUnitAssignment.findFirst.mockResolvedValue({
        id: 'other-assignment',
      });
    await expect(service.checkIn(actor, id, {})).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.reservationUnitOccupancy.createMany).not.toHaveBeenCalled();
    expect(tx.reservation.update).not.toHaveBeenCalled();
  });
  it('does not mutate reservation or emit attendance audit if occupancy insertion fails', async () => {
    withRoom();
    tx.reservationUnitOccupancy.createMany.mockRejectedValue(
      new Error('database failed'),
    );
    await expect(service.checkIn(actor, id, {})).rejects.toThrow(
      'database failed',
    );
    expect(tx.reservation.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('simulated concurrent arrival retries preserve one timestamp/occupancy/audit', async () => {
    withRoom();
    await Promise.all([
      service.checkIn(actor, id, {}),
      service.checkIn(actor, id, {}),
    ]);
    expect(tx.reservation.update).toHaveBeenCalledTimes(1);
    expect(tx.reservationUnitOccupancy.createMany).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });
  it.each(['early', 'overdue'])(
    'records %s departure without editing scheduled assignments, dates or prices',
    async (kind) => {
      withRoom();
      record.status = 'CHECKED_IN';
      if (kind === 'overdue')
        jest.setSystemTime(new Date('2026-09-09T06:00:00Z'));
      tx.reservationUnitOccupancy.findMany.mockResolvedValue([
        { accommodationUnitId: unitId },
      ]);
      await service.checkOut(actor, id, {});
      expect(tx.reservationUnitAssignment.updateMany).toHaveBeenCalledWith({
        where: {
          reservationRequirement: { reservationId: id },
          blocksAvailability: true,
        },
        data: { blocksAvailability: false },
      });
      expect(housekeeping.createCheckoutTasks).toHaveBeenCalledWith(
        tx,
        id,
        [unitId],
        actor.sub,
        {},
      );
      expect(tx.reservationUnitOccupancy.deleteMany).toHaveBeenCalledWith({
        where: { reservationId: id },
      });
      expect(tx.reservation.update).toHaveBeenCalledWith({
        where: { id },
        data: {
          status: 'CHECKED_OUT',
          completedBookingSales: new Prisma.Decimal('1200'),
          completedRentalSales: new Prisma.Decimal(0),
          checkedOutAt: new Date(),
          checkedOutByUserId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
        },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'reservation.checked_out' }),
        tx,
      );
    },
  );
  it('requires settlement for departure after a refund', async () => {
    record.status = 'CHECKED_IN';
    record.payments[0].refunds = [
      { amount: new Prisma.Decimal('100.00'), voidedAt: null },
    ];
    await expect(service.checkOut(actor, id, {})).rejects.toMatchObject({
      response: { blockers: ['PAYMENT_DUE'] },
    });
    expect(tx.reservationUnitOccupancy.deleteMany).not.toHaveBeenCalled();
  });
  it('departure retries ignore later financial corrections and preserve original attendance', async () => {
    record.status = 'CHECKED_IN';
    await Promise.all([
      service.checkOut(actor, id, {}),
      service.checkOut(actor, id, {}),
    ]);
    record.payments[0].voidedAt = new Date();
    await service.checkOut(actor, id, {});
    expect(tx.reservation.update).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(tx.reservationUnitOccupancy.deleteMany).toHaveBeenCalledTimes(1);
    await expect(service.checkIn(actor, id, {})).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it('returns missing booking consistently', async () => {
    tx.reservation.findUnique.mockResolvedValue(null);
    await expect(service.readiness(id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it('does not publish another notification for an already recorded check-in', async () => {
    record.status = 'CHECKED_IN';
    await service.checkIn(actor, id, {});
    expect(notifications.publish).not.toHaveBeenCalled();
  });
  it('propagates notification persistence failure through the check-in transaction', async () => {
    notifications.publish.mockRejectedValueOnce(
      new Error('notification persistence failed'),
    );
    await expect(service.checkIn(actor, id, {})).rejects.toThrow(
      'notification persistence failed',
    );
    expect(management.findOne).not.toHaveBeenCalled();
  });
});
