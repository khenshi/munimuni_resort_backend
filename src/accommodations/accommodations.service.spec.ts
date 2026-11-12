import { CatalogCacheService } from '../common/cache/catalog-cache.service';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import {
  AccommodationTypeStatus,
  AccommodationUnitStatus,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { AccommodationsService } from './accommodations.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['accommodations:update'],
  mustChangePassword: false,
};

describe('AccommodationsService', () => {
  const findAccommodationTypes = jest.fn<Promise<unknown[]>, [unknown]>();
  const findAccommodationUnit = jest.fn<Promise<unknown>, [unknown]>();
  const findAccommodationUnitBookings = jest.fn<
    Promise<unknown[]>,
    [unknown]
  >();
  const database = {
    accommodationType: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: findAccommodationTypes,
      update: jest.fn(),
    },
    accommodationUnit: {
      create: jest.fn(),
      delete: jest.fn(),
      findMany: jest.fn(),
      findUnique: findAccommodationUnit,
      count: jest.fn(),
      update: jest.fn(),
    },
    reservationUnitAssignment: {
      count: jest.fn(),
      findFirst: jest.fn(),
      findMany: findAccommodationUnitBookings,
    },
    reservationUnitOccupancy: { count: jest.fn(), findUnique: jest.fn() },
    amenity: { count: jest.fn() },
    package: { count: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new AccommodationsService(
    database as unknown as PrismaService,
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

  beforeEach(() => {
    jest.clearAllMocks();
    database.reservationUnitAssignment.findFirst.mockResolvedValue(null);
    database.reservationUnitOccupancy.findUnique.mockResolvedValue(null);
    database.$transaction.mockImplementation(
      async (operation: unknown): Promise<unknown> => {
        if (typeof operation === 'function') {
          return (operation as (transaction: typeof database) => unknown)(
            database,
          );
        }
        return Promise.all(operation as Promise<unknown>[]);
      },
    );
  });

  const typeRecord = {
    id: 'ce56cc18-9272-490c-900a-c459db55fef5',
    name: 'Deluxe Room',
    description: null,
    maxGuests: 4,
    status: AccommodationTypeStatus.INACTIVE,
    amenities: [],
    images: [],
    _count: { units: 0 },
    units: [],
    createdAt: new Date('2026-08-20T08:00:00.000Z'),
    updatedAt: new Date('2026-08-20T08:00:00.000Z'),
  };

  it('keeps type-only creation compatible and returns no generated units', async () => {
    database.accommodationType.create.mockResolvedValue(typeRecord);

    await expect(
      service.createType(
        actor,
        { name: 'Deluxe Room', maxGuests: 4, amenityIds: [] },
        {},
      ),
    ).resolves.toMatchObject({
      name: 'Deluxe Room',
      unitCount: 0,
      activeUnitCount: 0,
      generatedUnits: [],
    });
    expect(database.accommodationUnit.create).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('creates three ordered active units and audits each generated unit atomically', async () => {
    const generatedType = {
      ...typeRecord,
      status: AccommodationTypeStatus.ACTIVE,
      _count: { units: 3 },
      units: [{ id: 'unit-1' }, { id: 'unit-2' }, { id: 'unit-3' }],
    };
    database.accommodationType.create.mockResolvedValue(typeRecord);
    database.accommodationType.findUniqueOrThrow.mockResolvedValue(
      generatedType,
    );
    database.accommodationUnit.create
      .mockResolvedValueOnce({
        id: 'unit-1',
        code: 'DLX-01',
        name: 'Deluxe Room 1',
        status: AccommodationUnitStatus.ACTIVE,
        description: null,
        accommodationType: {
          id: typeRecord.id,
          name: typeRecord.name,
          maxGuests: typeRecord.maxGuests,
          status: AccommodationTypeStatus.ACTIVE,
          images: [],
        },
        createdAt: typeRecord.createdAt,
        updatedAt: typeRecord.updatedAt,
      })
      .mockResolvedValueOnce({
        id: 'unit-2',
        code: 'DLX-02',
        name: 'Deluxe Room 2',
        status: AccommodationUnitStatus.ACTIVE,
        description: null,
        accommodationType: {
          id: typeRecord.id,
          name: typeRecord.name,
          maxGuests: typeRecord.maxGuests,
          status: AccommodationTypeStatus.ACTIVE,
          images: [],
        },
        createdAt: typeRecord.createdAt,
        updatedAt: typeRecord.updatedAt,
      })
      .mockResolvedValueOnce({
        id: 'unit-3',
        code: 'DLX-03',
        name: 'Deluxe Room 3',
        status: AccommodationUnitStatus.ACTIVE,
        description: null,
        accommodationType: {
          id: typeRecord.id,
          name: typeRecord.name,
          maxGuests: typeRecord.maxGuests,
          status: AccommodationTypeStatus.ACTIVE,
          images: [],
        },
        createdAt: typeRecord.createdAt,
        updatedAt: typeRecord.updatedAt,
      });

    await expect(
      service.createType(
        actor,
        {
          name: 'Deluxe Room',
          maxGuests: 4,
          status: AccommodationTypeStatus.ACTIVE,
          amenityIds: [],
          unitGeneration: { count: 3, codePrefix: 'DLX' },
        },
        {},
      ),
    ).resolves.toMatchObject({
      unitCount: 3,
      activeUnitCount: 3,
      generatedUnits: [
        {
          id: 'unit-1',
          code: 'DLX-01',
          name: 'Deluxe Room 1',
          status: 'ACTIVE',
        },
        {
          id: 'unit-2',
          code: 'DLX-02',
          name: 'Deluxe Room 2',
          status: 'ACTIVE',
        },
        {
          id: 'unit-3',
          code: 'DLX-03',
          name: 'Deluxe Room 3',
          status: 'ACTIVE',
        },
      ],
    });
    expect(database.accommodationUnit.create).toHaveBeenCalledTimes(3);
    expect(audit.record).toHaveBeenCalledTimes(4);
    expect(database.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30_000,
    });
  });

  it('requires an accommodation type to be created as inactive', async () => {
    await expect(
      service.createType(
        actor,
        {
          name: 'Deluxe Room',
          maxGuests: 4,
          status: AccommodationTypeStatus.ACTIVE,
          amenityIds: [],
        },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('increases a target unit count without changing existing units', async () => {
    const before = {
      ...typeRecord,
      _count: { units: 3 },
      units: [{ id: 'unit-1' }, { id: 'unit-2' }, { id: 'unit-3' }],
    };
    const after = {
      ...before,
      _count: { units: 5 },
      units: [...before.units, { id: 'unit-4' }, { id: 'unit-5' }],
    };
    database.accommodationType.findUnique.mockResolvedValue(before);
    database.accommodationType.update.mockResolvedValue(before);
    database.accommodationType.findUniqueOrThrow.mockResolvedValue(after);
    database.accommodationUnit.findMany.mockResolvedValue([
      { code: 'DLX-01', name: 'Deluxe Room 1' },
      { code: 'DLX-02', name: 'Deluxe Room 2' },
      { code: 'DLX-03', name: 'Deluxe Room 3' },
    ]);
    database.accommodationUnit.create
      .mockResolvedValueOnce(generatedUnit('unit-4', 'DLX-04', 4))
      .mockResolvedValueOnce(generatedUnit('unit-5', 'DLX-05', 5));

    await expect(
      service.updateType(
        actor,
        typeRecord.id,
        {
          unitProvisioning: { targetCount: 5, codePrefix: 'DLX' },
        },
        {},
      ),
    ).resolves.toMatchObject({
      unitCount: 5,
      activeUnitCount: 5,
      generatedUnits: [
        { id: 'unit-4', code: 'DLX-04', name: 'Deluxe Room 4' },
        { id: 'unit-5', code: 'DLX-05', name: 'Deluxe Room 5' },
      ],
    });
    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    expect(database.accommodationUnit.create).toHaveBeenCalledTimes(2);
    expect(database.accommodationUnit.update).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledTimes(3);
    expect(database.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30_000,
    });
  });

  it('treats an already-reached target count as an idempotent no-op', async () => {
    const existing = {
      ...typeRecord,
      _count: { units: 5 },
      units: [
        { id: 'unit-1' },
        { id: 'unit-2' },
        { id: 'unit-3' },
        { id: 'unit-4' },
        { id: 'unit-5' },
      ],
    };
    database.accommodationType.findUnique.mockResolvedValue(existing);
    database.accommodationType.update.mockResolvedValue(existing);
    database.accommodationType.findUniqueOrThrow.mockResolvedValue(existing);
    database.accommodationUnit.findMany.mockResolvedValue([
      { code: 'DLX-01', name: 'Deluxe Room 1' },
      { code: 'DLX-02', name: 'Deluxe Room 2' },
      { code: 'DLX-03', name: 'Deluxe Room 3' },
      { code: 'DLX-04', name: 'Deluxe Room 4' },
      { code: 'DLX-05', name: 'Deluxe Room 5' },
    ]);

    await expect(
      service.updateType(
        actor,
        typeRecord.id,
        {
          unitProvisioning: { targetCount: 5, codePrefix: 'DLX' },
        },
        {},
      ),
    ).resolves.toMatchObject({ unitCount: 5, generatedUnits: [] });
    expect(database.accommodationUnit.create).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('rejects a lower target before changing the type or its units', async () => {
    const existing = {
      ...typeRecord,
      _count: { units: 5 },
      units: [
        { id: 'unit-1' },
        { id: 'unit-2' },
        { id: 'unit-3' },
        { id: 'unit-4' },
        { id: 'unit-5' },
      ],
    };
    database.accommodationType.findUnique.mockResolvedValue(existing);
    database.accommodationUnit.findMany.mockResolvedValue([
      { code: 'DLX-01', name: 'Deluxe Room 1' },
      { code: 'DLX-02', name: 'Deluxe Room 2' },
      { code: 'DLX-03', name: 'Deluxe Room 3' },
      { code: 'DLX-04', name: 'Deluxe Room 4' },
      { code: 'DLX-05', name: 'Deluxe Room 5' },
    ]);

    await expect(
      service.updateType(
        actor,
        typeRecord.id,
        {
          unitProvisioning: { targetCount: 3, codePrefix: 'DLX' },
        },
        {},
      ),
    ).rejects.toThrow(ConflictException);
    expect(database.accommodationType.update).not.toHaveBeenCalled();
    expect(database.accommodationUnit.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('serializes concurrent target-five requests and creates only two missing units', async () => {
    const units = [
      { id: 'unit-1', code: 'DLX-01', name: 'Deluxe Room 1' },
      { id: 'unit-2', code: 'DLX-02', name: 'Deluxe Room 2' },
      { id: 'unit-3', code: 'DLX-03', name: 'Deluxe Room 3' },
    ];
    let transactionQueue = Promise.resolve<unknown>(undefined);
    database.$transaction.mockImplementation((operation: unknown) => {
      const result = transactionQueue.then(() =>
        (operation as (transaction: typeof database) => Promise<unknown>)(
          database,
        ),
      );
      transactionQueue = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    });
    database.accommodationType.findUnique.mockImplementation(() =>
      Promise.resolve(typeWithUnits(units)),
    );
    database.accommodationType.update.mockImplementation(() =>
      Promise.resolve(typeWithUnits(units)),
    );
    database.accommodationType.findUniqueOrThrow.mockImplementation(() =>
      Promise.resolve(typeWithUnits(units)),
    );
    database.accommodationUnit.findMany.mockImplementation(() =>
      Promise.resolve(units.map(({ code, name }) => ({ code, name }))),
    );
    database.accommodationUnit.create.mockImplementation(
      ({ data }: { data: { code: string; name: string } }) => {
        const sequence = Number(data.code.split('-').at(-1));
        const unit = {
          ...generatedUnit(`unit-${sequence}`, data.code, sequence),
          name: data.name,
        };
        units.push({ id: unit.id, code: unit.code, name: unit.name });
        return Promise.resolve(unit);
      },
    );

    const results = await Promise.all([
      service.updateType(
        actor,
        typeRecord.id,
        { unitProvisioning: { targetCount: 5, codePrefix: 'DLX' } },
        {},
      ),
      service.updateType(
        actor,
        typeRecord.id,
        { unitProvisioning: { targetCount: 5, codePrefix: 'DLX' } },
        {},
      ),
    ]);

    expect(units).toHaveLength(5);
    expect(database.accommodationUnit.create).toHaveBeenCalledTimes(2);
    expect(
      results.map(({ generatedUnits }) => generatedUnits.length).sort(),
    ).toEqual([0, 2]);
    expect(database.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('turns a generated-code collision into a conflict inside the atomic transaction', async () => {
    database.accommodationType.create.mockResolvedValue(typeRecord);
    database.accommodationUnit.create.mockRejectedValueOnce({
      code: 'P2002',
      meta: { target: ['code'] },
    });

    await expect(
      service.createType(
        actor,
        {
          name: 'Deluxe Room',
          maxGuests: 4,
          amenityIds: [],
          unitGeneration: { count: 3, codePrefix: 'DLX' },
        },
        {},
      ),
    ).rejects.toThrow('Accommodation unit code is already in use');
    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(database.accommodationType.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it.each([
    [
      'unit creation',
      () =>
        database.accommodationUnit.create.mockRejectedValueOnce(
          new Error('unit failure'),
        ),
    ],
    [
      'unit audit',
      () =>
        audit.record
          .mockResolvedValueOnce(undefined)
          .mockRejectedValueOnce(new Error('audit failure')),
    ],
  ])('does not return a partial type when %s fails', async (_label, fail) => {
    database.accommodationType.create.mockResolvedValue(typeRecord);
    database.accommodationUnit.create.mockResolvedValue(
      generatedUnit('unit-1', 'DLX-01', 1),
    );
    fail();

    await expect(
      service.createType(
        actor,
        {
          name: 'Deluxe Room',
          maxGuests: 4,
          amenityIds: [],
          unitGeneration: { count: 1, codePrefix: 'DLX' },
        },
        {},
      ),
    ).rejects.toThrow(/failure/);
    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(database.accommodationType.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it.each(['INACTIVE', 'MAINTENANCE'])(
    'rejects direct %s status changes for an assigned unit',
    async (status) => {
      database.accommodationUnit.findUnique.mockResolvedValue({
        id: 'unit-1',
        accommodationTypeId: typeRecord.id,
        status: 'ACTIVE',
        accommodationType: typeRecord,
      });
      database.reservationUnitAssignment.findFirst.mockResolvedValue({
        id: 'assignment-1',
      });
      await expect(
        service.updateUnit(
          actor,
          'unit-1',
          { status: status as AccommodationUnitStatus },
          {},
        ),
      ).rejects.toMatchObject({
        response: { code: 'DEACTIVATION_REQUIRES_REVIEW' },
      });
      expect(database.accommodationUnit.update).not.toHaveBeenCalled();
    },
  );

  it('preserves activation of an inactive assigned unit', async () => {
    const before = {
      ...generatedUnit('unit-1', 'DLX-01', 1),
      status: AccommodationUnitStatus.INACTIVE,
    };
    database.accommodationUnit.findUnique.mockResolvedValue(before);
    database.accommodationUnit.update.mockResolvedValue({
      ...before,
      status: AccommodationUnitStatus.ACTIVE,
    });
    await expect(
      service.updateUnit(
        actor,
        before.id,
        { status: AccommodationUnitStatus.ACTIVE },
        {},
      ),
    ).resolves.toMatchObject({ status: 'ACTIVE' });
    expect(database.reservationUnitAssignment.findFirst).not.toHaveBeenCalled();
  });

  it('prevents removal of the last active unit from an active type', async () => {
    database.accommodationUnit.findUnique.mockResolvedValue({
      id: '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
      code: 'D-01',
      name: 'Deluxe Room 1',
      description: null,
      status: AccommodationUnitStatus.ACTIVE,
      accommodationType: {
        id: 'ce56cc18-9272-490c-900a-c459db55fef5',
        name: 'Deluxe Room',
        maxGuests: 4,
        status: AccommodationTypeStatus.ACTIVE,
      },
      createdAt: new Date('2026-08-20T08:00:00.000Z'),
      updatedAt: new Date('2026-08-20T08:00:00.000Z'),
    });
    database.accommodationUnit.count.mockResolvedValue(0);

    await expect(
      service.updateUnit(
        actor,
        '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
        { status: AccommodationUnitStatus.MAINTENANCE },
        {},
      ),
    ).rejects.toThrow(
      'An active accommodation type must retain at least one active unit',
    );
    expect(database.accommodationUnit.update).not.toHaveBeenCalled();
  });

  it('deletes an inactive unreferenced unit and records the audit event', async () => {
    const unit = {
      ...generatedUnit('unit-1', 'DLX-01', 1),
      status: AccommodationUnitStatus.INACTIVE,
    };
    database.accommodationUnit.findUnique.mockResolvedValue(unit);
    database.reservationUnitAssignment.count.mockResolvedValue(0);
    database.reservationUnitOccupancy.count.mockResolvedValue(0);
    database.accommodationUnit.delete.mockResolvedValue(unit);

    await expect(
      service.deleteUnit(actor, unit.id, {}),
    ).resolves.toBeUndefined();
    expect(database.accommodationUnit.delete).toHaveBeenCalledWith({
      where: { id: unit.id },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCOMMODATION_UNIT_DELETED',
        targetId: unit.id,
      }),
      database,
    );
  });

  it('does not delete an active or referenced unit', async () => {
    const activeUnit = {
      ...generatedUnit('unit-1', 'DLX-01', 1),
      status: AccommodationUnitStatus.ACTIVE,
    };
    database.accommodationUnit.findUnique.mockResolvedValue(activeUnit);
    await expect(service.deleteUnit(actor, activeUnit.id, {})).rejects.toThrow(
      'Deactivate the accommodation unit before permanently deleting it',
    );
    expect(database.accommodationUnit.delete).not.toHaveBeenCalled();

    const referencedUnit = {
      ...generatedUnit('unit-2', 'DLX-02', 2),
      status: AccommodationUnitStatus.INACTIVE,
    };
    database.accommodationUnit.findUnique.mockResolvedValue(referencedUnit);
    database.reservationUnitAssignment.count.mockResolvedValue(1);
    database.reservationUnitOccupancy.count.mockResolvedValue(0);
    await expect(
      service.deleteUnit(actor, referencedUnit.id, {}),
    ).rejects.toThrow('reservation history or is currently occupied');
    expect(database.accommodationUnit.delete).not.toHaveBeenCalled();
  });

  it('only queries active types with active units for the public catalog', async () => {
    database.accommodationType.findMany.mockResolvedValue([]);

    await expect(service.listPublicTypes()).resolves.toEqual({ data: [] });
    expect(database.accommodationType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: AccommodationTypeStatus.ACTIVE,
          units: { some: { status: AccommodationUnitStatus.ACTIVE } },
        },
      }),
    );
  });

  it('returns ordered provider-safe images in accommodation responses', async () => {
    database.accommodationType.findMany.mockResolvedValue([
      {
        id: 'ce56cc18-9272-490c-900a-c459db55fef5',
        name: 'Deluxe Room',
        description: 'Pool-facing room',
        maxGuests: 4,
        status: AccommodationTypeStatus.ACTIVE,
        amenities: [],
        images: [
          {
            id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
            secureUrl:
              'https://res.cloudinary.com/test/image/upload/deluxe-room.jpg',
            width: 1600,
            height: 1200,
            format: 'jpg',
            altText: 'Deluxe room facing the pool',
            position: 0,
            isCover: true,
          },
        ],
        _count: { units: 2 },
        units: [{ id: '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43' }],
        createdAt: new Date('2026-08-20T08:00:00.000Z'),
        updatedAt: new Date('2026-08-27T08:00:00.000Z'),
      },
    ]);

    const response = await service.listPublicTypes();

    expect(response.data[0]?.images).toEqual([
      {
        id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
        url: 'https://res.cloudinary.com/test/image/upload/deluxe-room.jpg',
        width: 1600,
        height: 1200,
        format: 'jpg',
        altText: 'Deluxe room facing the pool',
        position: 0,
        isCover: true,
      },
    ]);
    expect(response.data[0]?.images[0]).not.toHaveProperty('publicId');
    expect(response.data[0]?.images[0]).not.toHaveProperty('providerAssetId');
    const query = findAccommodationTypes.mock.calls[0]?.[0];
    expect(query).toHaveProperty('select.images.orderBy', [
      { position: 'asc' },
      { id: 'asc' },
    ]);
  });

  it('inherits ordered type images in accommodation unit responses', async () => {
    findAccommodationUnit.mockResolvedValue({
      id: '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
      code: 'D-01',
      name: 'Deluxe Room 1',
      description: null,
      status: AccommodationUnitStatus.ACTIVE,
      accommodationType: {
        id: 'ce56cc18-9272-490c-900a-c459db55fef5',
        name: 'Deluxe Room',
        maxGuests: 4,
        status: AccommodationTypeStatus.ACTIVE,
        images: [
          {
            id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
            secureUrl:
              'https://res.cloudinary.com/test/image/upload/deluxe-room.jpg',
            width: 1600,
            height: 1200,
            format: 'jpg',
            altText: null,
            position: 0,
            isCover: true,
            providerAssetId: 'must-not-leak',
            publicId: 'must-not-leak',
          },
        ],
      },
      createdAt: new Date('2026-08-20T08:00:00.000Z'),
      updatedAt: new Date('2026-08-27T08:00:00.000Z'),
    });

    const response = await service.getUnit(
      '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
    );

    expect(response.images).toEqual([
      {
        id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
        url: 'https://res.cloudinary.com/test/image/upload/deluxe-room.jpg',
        width: 1600,
        height: 1200,
        format: 'jpg',
        altText: null,
        position: 0,
        isCover: true,
      },
    ]);
    expect(response.accommodationType).not.toHaveProperty('images');
    expect(response.images[0]).not.toHaveProperty('providerAssetId');
    expect(response.images[0]).not.toHaveProperty('publicId');
    expect(findAccommodationUnit.mock.calls[0]?.[0]).toHaveProperty(
      'select.accommodationType.select.images.orderBy',
      [{ position: 'asc' }, { id: 'asc' }],
    );
  });

  it('lists current and upcoming bookings assigned to a unit', async () => {
    findAccommodationUnit.mockResolvedValue({ id: 'unit-1' });
    findAccommodationUnitBookings.mockResolvedValue([
      {
        id: 'assignment-1',
        startDate: new Date('2026-11-20T00:00:00.000Z'),
        endDate: new Date('2026-11-22T00:00:00.000Z'),
        reservationRequirement: {
          reservation: {
            id: 'reservation-1',
            bookingReference: 'MUNI-001',
            status: 'CONFIRMED',
            packageName: 'Overnight package',
            contactFirstName: 'Maria',
            contactLastName: 'Santos',
            guestCount: 2,
          },
        },
      },
    ]);

    await expect(service.listUnitBookings('unit-1')).resolves.toEqual({
      data: [
        {
          id: 'reservation-1',
          bookingReference: 'MUNI-001',
          status: 'CONFIRMED',
          packageName: 'Overnight package',
          guestName: 'Maria Santos',
          guestCount: 2,
          startDate: '2026-11-20',
          endDate: '2026-11-22',
        },
      ],
    });
    expect(findAccommodationUnitBookings.mock.calls[0]?.[0]).toMatchObject({
      where: {
        accommodationUnitId: 'unit-1',
        blocksAvailability: true,
        reservationRequirement: {
          reservation: { status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
        },
      },
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
    });
  });
});

function generatedUnit(id: string, code: string, sequence: number) {
  return {
    id,
    code,
    name: `Deluxe Room ${sequence}`,
    status: AccommodationUnitStatus.ACTIVE,
    description: null,
    accommodationType: {
      id: 'ce56cc18-9272-490c-900a-c459db55fef5',
      name: 'Deluxe Room',
      maxGuests: 4,
      status: AccommodationTypeStatus.INACTIVE,
      images: [],
    },
    createdAt: new Date('2026-08-20T08:00:00.000Z'),
    updatedAt: new Date('2026-08-20T08:00:00.000Z'),
  };
}

function typeWithUnits(units: Array<{ id: string }>) {
  return {
    id: 'ce56cc18-9272-490c-900a-c459db55fef5',
    name: 'Deluxe Room',
    description: null,
    maxGuests: 4,
    status: AccommodationTypeStatus.INACTIVE,
    amenities: [],
    images: [],
    _count: { units: units.length },
    units: units.map(({ id }) => ({ id })),
    createdAt: new Date('2026-08-20T08:00:00.000Z'),
    updatedAt: new Date('2026-08-20T08:00:00.000Z'),
  };
}
