import { CatalogCacheService } from '../common/cache/catalog-cache.service';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { UnitDeactivationService } from './unit-deactivation.service';
import { assertUnitHasNoBlockingBookings } from './unit-booking-safety';
import { Prisma } from '../generated/prisma/client';
import type { AccessTokenPayload } from '../auth/auth.types';

const sourceId = '00000000-0000-4000-8000-000000000001';
const replacementId = '00000000-0000-4000-8000-000000000002';
const typeId = '00000000-0000-4000-8000-000000000003';
const assignmentId = '00000000-0000-4000-8000-000000000004';
const reservationId = '00000000-0000-4000-8000-000000000005';
const actor = { sub: sourceId } as AccessTokenPayload;
const unit = (id = sourceId) => ({
  id,
  code: id === sourceId ? 'D-01' : 'D-02',
  name: 'Deluxe',
  status: 'ACTIVE',
  accommodationTypeId: typeId,
  updatedAt: new Date('2026-10-01'),
  accommodationType: { status: 'ACTIVE', maxGuests: 4 },
});
const row = (
  id = assignmentId,
  status = 'CONFIRMED',
  start = '2026-11-01',
  end = '2026-11-03',
) => ({
  id,
  startDate: new Date(start),
  endDate: new Date(end),
  bookingPaymentRequest: null,
  reservationRequirement: {
    accommodationTypeId: typeId,
    maxGuestsPerUnit: 4,
    reservation: {
      id: reservationId,
      bookingReference: 'MUNI-TEST',
      status,
      startDate: new Date(start),
      endDate: new Date(end),
      updatedAt: new Date('2026-10-01'),
    },
  },
});

describe('Booking-safe unit deactivation', () => {
  const db = {
    accommodationUnit: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    reservationUnitAssignment: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    reservationUnitOccupancy: { findUnique: jest.fn(), findMany: jest.fn() },
    packageAccommodationRequirement: { aggregate: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new UnitDeactivationService(
    db as unknown as PrismaService,
    audit as unknown as AuditService,
    {
      afterCommit: async (_families: unknown, work: () => Promise<unknown>) =>
        work(),
      read: async (
        _family: unknown,
        _inputs: unknown,
        _schema: unknown,
        loader: () => Promise<unknown>,
      ) => loader(),
    } as unknown as CatalogCacheService,
  );
  let affected: ReturnType<typeof row>[];
  let conflicts: { accommodationUnitId: string }[];
  beforeEach(() => {
    jest.resetAllMocks();
    affected = [row()];
    conflicts = [];
    db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) =>
      fn(db),
    );
    db.accommodationUnit.findUnique.mockResolvedValue(unit());
    db.accommodationUnit.findMany.mockResolvedValue([unit(replacementId)]);
    db.accommodationUnit.count.mockResolvedValue(1);
    db.packageAccommodationRequirement.aggregate.mockResolvedValue({
      _max: { quantity: 1 },
    });
    db.reservationUnitAssignment.findMany.mockImplementation(
      (args: { select: { id?: boolean } }) =>
        Promise.resolve(args.select.id ? affected : conflicts),
    );
    db.reservationUnitOccupancy.findUnique.mockResolvedValue(null);
    db.reservationUnitOccupancy.findMany.mockResolvedValue([]);
    db.reservationUnitAssignment.findFirst.mockResolvedValue(null);
  });
  async function confirmation() {
    const preview = await service.preview(sourceId);
    return {
      previewToken: preview.previewToken,
      reason: 'Repairs required',
      replacements: affected.map((item) => ({
        assignmentId: item.id,
        replacementUnitId: replacementId,
      })),
    };
  }
  it('previews booking dates, references and suggestions without writes or locks', async () => {
    const preview = await service.preview(sourceId);
    expect(preview.affectedReservations[0]).toMatchObject({
      bookingReference: 'MUNI-TEST',
      status: 'CONFIRMED',
      startDate: '2026-11-01',
      endDate: '2026-11-03',
      suggestedReplacement: { id: replacementId },
    });
    expect(preview.canDeactivate).toBe(true);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(db.accommodationUnit.update).not.toHaveBeenCalled();
    expect(db.reservationUnitAssignment.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('deactivates an unused unit with an empty approved assignment list', async () => {
    affected = [];
    await expect(
      service.confirm(actor, sourceId, await confirmation(), {}),
    ).resolves.toMatchObject({ status: 'INACTIVE', replacements: [] });
    expect(db.accommodationUnit.update).toHaveBeenCalledWith({
      where: { id: sourceId },
      data: { status: 'INACTIVE' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCOMMODATION_UNIT_DEACTIVATED',
        details: expect.objectContaining({
          reason: 'Repairs required',
        }) as unknown,
      }),
      expect.anything(),
    );
  });
  it.each(['CONFIRMED'])(
    'moves a %s assignment in place and records actor and reference',
    async (status) => {
      affected = [row(assignmentId, status)];
      const result = await service.confirm(
        actor,
        sourceId,
        await confirmation(),
        {},
      );
      expect(result.replacements[0]).toMatchObject({
        originalUnitId: sourceId,
        replacementUnitId: replacementId,
        bookingReference: 'MUNI-TEST',
      });
      expect(db.reservationUnitAssignment.update).toHaveBeenCalledWith({
        where: { id: assignmentId },
        data: { accommodationUnitId: replacementId },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: sourceId,
          action: 'ACCOMMODATION_UNIT_DEACTIVATED',
        }),
        db,
      );
    },
  );
  it('permits a shared replacement across disjoint reservation periods', async () => {
    affected = [
      row(),
      row(
        '00000000-0000-4000-8000-000000000006',
        'CONFIRMED',
        '2026-11-03',
        '2026-11-04',
      ),
    ];
    const dto = await confirmation();
    await expect(
      service.confirm(actor, sourceId, dto, {}),
    ).resolves.toMatchObject({ replacements: expect.any(Array) as unknown });
    expect(db.reservationUnitAssignment.update).toHaveBeenCalledTimes(2);
  });
  it('does not suggest the same replacement to competing overlapping reservations', async () => {
    affected = [row(), row('00000000-0000-4000-8000-000000000006')];
    const preview = await service.preview(sourceId);
    expect(preview.unresolvedAssignmentIds).toHaveLength(1);
    expect(
      preview.affectedReservations.filter((item) => item.suggestedReplacement),
    ).toHaveLength(1);
    await expect(
      service.confirm(actor, sourceId, await confirmation(), {}),
    ).rejects.toMatchObject({ response: { code: 'REPLACEMENT_UNAVAILABLE' } });
    expect(db.reservationUnitAssignment.update).not.toHaveBeenCalled();
  });
  it.each(['inactive', 'wrong-type', 'capacity', 'source'])(
    'rejects %s replacement without any writes',
    async (failure) => {
      const dto = await confirmation();
      const candidate = unit(replacementId);
      if (failure === 'inactive') candidate.status = 'INACTIVE';
      if (failure === 'wrong-type')
        candidate.accommodationTypeId = reservationId;
      if (failure === 'capacity') candidate.accommodationType.maxGuests = 2;
      if (failure === 'source')
        dto.replacements[0].replacementUnitId = sourceId;
      db.accommodationUnit.findMany.mockResolvedValue([candidate]);
      await expect(
        service.confirm(actor, sourceId, dto, {}),
      ).rejects.toMatchObject({ response: { code: 'INVALID_REPLACEMENT' } });
      expect(db.accommodationUnit.update).not.toHaveBeenCalled();
    },
  );
  it('rejects a replacement that becomes booked or held after preview', async () => {
    const dto = await confirmation();
    conflicts = [{ accommodationUnitId: replacementId }];
    await expect(
      service.confirm(actor, sourceId, dto, {}),
    ).rejects.toMatchObject({ response: { code: 'REPLACEMENT_UNAVAILABLE' } });
    expect(db.reservationUnitAssignment.update).not.toHaveBeenCalled();
  });
  it('returns unresolved assignments when no compatible unit is available', async () => {
    db.accommodationUnit.findMany.mockResolvedValue([]);
    const preview = await service.preview(sourceId);
    expect(preview.canDeactivate).toBe(false);
    expect(preview.affectedReservations[0].blocker).toBe(
      'NO_COMPATIBLE_REPLACEMENT',
    );
  });
  it.each(['checked-in', 'occupancy-only'])(
    'blocks %s guests',
    async (kind) => {
      if (kind === 'checked-in') affected = [row(assignmentId, 'CHECKED_IN')];
      else
        db.reservationUnitOccupancy.findUnique.mockResolvedValue({
          reservationId,
        });
      const preview = await service.preview(sourceId);
      expect(preview.hasCheckedInOccupant).toBe(true);
      await expect(
        service.confirm(actor, sourceId, await confirmation(), {}),
      ).rejects.toMatchObject({ response: { code: 'CHECKED_IN' } });
    },
  );
  it('blocks overdue physical occupancy on the replacement', async () => {
    db.reservationUnitOccupancy.findMany.mockResolvedValue([
      {
        accommodationUnitId: replacementId,
        accommodationUnit: { accommodationTypeId: typeId, status: 'ACTIVE' },
        reservation: {
          packageType: 'OVERNIGHT',
          startDate: new Date('2020-01-01'),
          endDate: new Date('2020-01-02'),
          checkInTime: '14:00',
          checkOutTime: '12:00',
        },
      },
    ]);
    expect((await service.preview(sourceId)).canDeactivate).toBe(false);
    await expect(
      service.confirm(actor, sourceId, await confirmation(), {}),
    ).rejects.toMatchObject({ response: { code: 'REPLACEMENT_UNAVAILABLE' } });
  });
  it('rejects an incomplete approval', async () => {
    const dto = await confirmation();
    dto.replacements = [];
    await expect(
      service.confirm(actor, sourceId, dto, {}),
    ).rejects.toMatchObject({ response: { code: 'UNRESOLVED_ASSIGNMENTS' } });
  });
  it('rejects changed booking state and newly discovered assignments', async () => {
    const dto = await confirmation();
    affected = [row(assignmentId, 'PENDING')];
    await expect(
      service.confirm(actor, sourceId, dto, {}),
    ).rejects.toMatchObject({ response: { code: 'STALE_PREVIEW' } });
  });
  it('rechecks impact after acquiring locks', async () => {
    const dto = await confirmation();
    let changed = false;
    db.$queryRaw.mockImplementation(() => {
      if (!changed) {
        affected.push(row('00000000-0000-4000-8000-000000000006'));
        changed = true;
      }
    });
    await expect(
      service.confirm(actor, sourceId, dto, {}),
    ).rejects.toMatchObject({ response: { code: 'STALE_PREVIEW' } });
  });
  it('retains catalog capacity safeguards', async () => {
    db.accommodationUnit.count.mockResolvedValue(0);
    expect((await service.preview(sourceId)).catalogBlocker).toContain(
      'at least one',
    );
    await expect(
      service.confirm(actor, sourceId, await confirmation(), {}),
    ).rejects.toThrow('at least one');
  });
  it('maps a database overlap/concurrency failure to a refreshable error', async () => {
    db.reservationUnitAssignment.update.mockRejectedValue({ code: 'P2004' });
    await expect(
      service.confirm(actor, sourceId, await confirmation(), {}),
    ).rejects.toMatchObject({ response: { code: 'BOOKING_CONFLICT' } });
    expect(db.accommodationUnit.update).not.toHaveBeenCalled();
  });
  it('keeps audit failure inside the transaction and does not report success', async () => {
    audit.record.mockRejectedValue(new Error('audit unavailable'));
    await expect(
      service.confirm(actor, sourceId, await confirmation(), {}),
    ).rejects.toMatchObject({ response: { code: 'DEACTIVATION_FAILED' } });
    expect(db.accommodationUnit.update).not.toHaveBeenCalled();
  });
  it('previews and moves a valid pending-review payment hold without changing its owner or dates', async () => {
    const bookingSnapshot = {
      version: 1,
      package: {
        id: typeId,
        name: 'Room',
        type: 'OVERNIGHT',
        pricingMode: 'FIXED',
        basePrice: '100.00',
        entrancePricePerGuest: null,
        includedGuests: 4,
        inclusions: [],
        accommodationRequirements: [
          {
            accommodationTypeId: typeId,
            accommodationTypeName: 'Room',
            maxGuestsPerUnit: 4,
            quantity: 1,
          },
        ],
      },
      stay: {
        startDate: '2026-11-01',
        endDate: '2026-11-03',
        guestCount: 4,
        numberOfNights: 2,
      },
      contact: {
        firstName: 'Test',
        lastName: 'Guest',
        email: 'test@example.com',
        phone: '123',
      },
      specialRequests: null,
      extras: [],
      pricing: {
        chargedEntranceGuestCount: 0,
        packageSubtotal: '100.00',
        entranceSubtotal: '0.00',
        extrasSubtotal: '0.00',
        totalAmount: '100.00',
      },
      policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
    };
    const hold = {
      ...row(),
      reservationRequirement: null,
      bookingPaymentRequest: {
        id: reservationId,
        reference: 'BPR-TEST',
        status: 'PENDING_REVIEW',
        rejectionCode: null,
        checkoutHold: {
          startDate: new Date('2026-11-01'),
          endDate: new Date('2026-11-03'),
          bookingSnapshot,
        },
      },
    };
    db.reservationUnitAssignment.findMany.mockImplementation(
      (args: { select: { id?: boolean } }) =>
        Promise.resolve(args.select.id ? [hold] : []),
    );
    const preview = await service.preview(sourceId);
    expect(preview.affectedReservations).toEqual([]);
    expect(preview.validPaymentRequestHolds[0]).toMatchObject({
      paymentRequestReference: 'BPR-TEST',
      blocker: null,
      suggestedReplacement: { id: replacementId },
    });
    await expect(
      service.confirm(
        actor,
        sourceId,
        {
          previewToken: preview.previewToken,
          reason: 'Repairs required',
          replacements: [{ assignmentId, replacementUnitId: replacementId }],
        },
        {},
      ),
    ).resolves.toMatchObject({
      replacements: [{ paymentRequestReference: 'BPR-TEST' }],
    });
    expect(db.reservationUnitAssignment.update).toHaveBeenCalledWith({
      where: { id: assignmentId },
      data: { accommodationUnitId: replacementId },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'booking_payment_request.units_reassigned',
        targetId: reservationId,
      }),
      db,
    );
  });
  it('ignores released/expired inventory without expiring records during preview', async () => {
    affected = [];
    await service.preview(sourceId);
    expect(db.reservationUnitAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ blocksAvailability: true }) as unknown,
      }),
    );
    expect(db.reservationUnitAssignment.update).not.toHaveBeenCalled();
  });
  it('guards direct status changes when blocking assignments or occupancy exist', async () => {
    db.reservationUnitAssignment.findFirst.mockResolvedValue({
      id: assignmentId,
    });
    await expect(
      assertUnitHasNoBlockingBookings(
        db as unknown as Prisma.TransactionClient,
        sourceId,
      ),
    ).rejects.toMatchObject({
      response: { code: 'DEACTIVATION_REQUIRES_REVIEW' },
    });
    db.reservationUnitAssignment.findFirst.mockResolvedValue(null);
    db.reservationUnitOccupancy.findUnique.mockResolvedValue({ reservationId });
    await expect(
      assertUnitHasNoBlockingBookings(
        db as unknown as Prisma.TransactionClient,
        sourceId,
      ),
    ).rejects.toMatchObject({
      response: { code: 'DEACTIVATION_REQUIRES_REVIEW' },
    });
  });
});
