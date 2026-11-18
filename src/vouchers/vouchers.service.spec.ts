import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {
  CreateVoucherDto,
  UpdateVoucherDto,
  voucherDefinitionSchema,
} from './dto/vouchers.dto';
import { VouchersService } from './vouchers.service';

const packageId = 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38';
const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['vouchers:create', 'vouchers:update'],
  mustChangePassword: false,
};
const definition = {
  code: 'STAY10',
  name: 'Overnight discount',
  status: 'ACTIVE' as const,
  discountType: 'PERCENTAGE' as const,
  value: '10.00',
  maxRedemptions: null,
  applicationBasis: 'SUBTOTAL' as const,
  chargeScope: 'PACKAGE_ONLY' as const,
  packageType: 'OVERNIGHT' as const,
  packageIds: [packageId],
  startsAt: null,
  endsAt: null,
};
const record = {
  id: '4da3afc6-497f-4a84-97ee-76f9769e1cb7',
  ...definition,
  value: new Prisma.Decimal(definition.value),
  targets: [{ packageId }],
  redemptions: [],
  _count: { redemptions: 0 },
  createdAt: new Date('2026-10-27T00:00:00Z'),
  updatedAt: new Date('2026-10-27T00:00:00Z'),
};

describe('voucher definitions', () => {
  const tx = {
    $queryRaw: jest.fn(),
    voucher: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    package: { findMany: jest.fn() },
  };
  const db = {
    ...tx,
    $transaction: jest.fn((work: (value: typeof tx) => unknown) => work(tx)),
  };
  const audit = { record: jest.fn() };
  const redemptions = { releaseExpiredCheckoutHolds: jest.fn() };
  const service = new VouchersService(
    db as never,
    audit as never,
    redemptions as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    tx.voucher.findUnique.mockResolvedValue(record);
    tx.voucher.findMany.mockResolvedValue([record]);
    tx.voucher.count.mockResolvedValue(1);
    tx.voucher.create.mockResolvedValue(record);
    tx.voucher.update.mockResolvedValue(record);
    tx.package.findMany.mockResolvedValue([
      { id: packageId, type: 'OVERNIGHT' },
    ]);
  });

  it('normalizes voucher codes and preserves decimal values', () => {
    const parsed = CreateVoucherDto.schema.parse({
      ...definition,
      code: '  stay10  ',
    });
    expect(parsed.code).toBe('STAY10');
    expect(parsed.value).toBe('10.00');
    expect(
      voucherDefinitionSchema.safeParse({ ...definition, value: 'invalid' })
        .success,
    ).toBe(false);
  });

  it.each([
    { value: '0' },
    { value: '100.01' },
    { value: '-1.00' },
    { maxRedemptions: 0 },
    { packageIds: [packageId, packageId] },
    { applicationBasis: 'PER_NIGHT', packageType: 'DAY_TOUR' },
    { applicationBasis: 'PER_NIGHT', packageType: null },
    { startsAt: '2026-10-28T00:00:00Z', endsAt: '2026-10-27T00:00:00Z' },
    { code: 'invalid code' },
  ])('rejects invalid voucher configuration %j', (override) => {
    expect(
      voucherDefinitionSchema.safeParse({ ...definition, ...override }).success,
    ).toBe(false);
  });

  it('creates a normalized voucher without requiring a reason', async () => {
    await expect(
      service.create(actor, { ...definition, code: ' stay10 ' }, {}),
    ).resolves.toMatchObject({ code: 'STAY10', value: '10.00' });
    expect(tx.voucher.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'STAY10',
          maxRedemptions: null,
          targets: { create: [{ packageId }] },
        }) as unknown,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'VOUCHER_CREATED',
        details: expect.objectContaining({
          reason: null,
        }) as unknown,
      }),
      tx,
    );
  });

  it('rejects missing and incompatible package targets before creating a voucher', async () => {
    tx.package.findMany.mockResolvedValue([]);
    await expect(
      service.create(actor, { ...definition }, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    tx.package.findMany.mockResolvedValue([
      { id: packageId, type: 'DAY_TOUR' },
    ]);
    await expect(
      service.create(actor, { ...definition }, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.voucher.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('validates the merged update and allows an optional reason', async () => {
    expect(
      UpdateVoucherDto.schema.safeParse({ status: 'INACTIVE' }).success,
    ).toBe(true);
    expect(
      UpdateVoucherDto.schema.safeParse({ reason: 'Only a reason' }).success,
    ).toBe(false);
    await expect(
      service.update(
        actor,
        record.id,
        {
          packageType: 'DAY_TOUR',
          applicationBasis: 'PER_NIGHT',
          reason: 'Edit',
        },
        {},
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.voucher.update).not.toHaveBeenCalled();
  });

  it('updates a voucher without a reason and records a null audit reason', async () => {
    await expect(
      service.update(actor, record.id, { name: 'Updated name' }, {}),
    ).resolves.toMatchObject({ id: record.id });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'VOUCHER_UPDATED',
        details: expect.objectContaining({ reason: null }) as unknown,
      }),
      tx,
    );
  });

  it('locks and deactivates a voucher without modifying its code', async () => {
    tx.voucher.update.mockResolvedValue({ ...record, status: 'INACTIVE' });
    await service.update(
      actor,
      record.id,
      { status: 'INACTIVE', reason: 'Campaign ended' },
      {},
    );
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const call = tx.voucher.update.mock.calls[0] as [{ data: object }];
    expect(call[0].data).not.toHaveProperty('code');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'VOUCHER_DEACTIVATED' }),
      tx,
    );
  });

  it('returns not found for missing vouchers', async () => {
    tx.voucher.findUnique.mockResolvedValue(null);
    await expect(service.findOne(record.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.update(
        actor,
        record.id,
        { name: 'Edit', reason: 'Correction' },
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reconciles expired holds before returning staff redemption state', async () => {
    const heldRecord = {
      ...record,
      redemptions: [{ status: 'HELD' as const, consumedAt: null }],
    };
    tx.voucher.findMany.mockResolvedValue([heldRecord]);
    redemptions.releaseExpiredCheckoutHolds.mockImplementation(() => {
      heldRecord.redemptions = [];
    });

    const result = await service.list({ page: 1, limit: 20 });

    expect(redemptions.releaseExpiredCheckoutHolds).toHaveBeenCalledWith(tx);
    expect(result.data[0]).toMatchObject({ redemptionStatus: 'AVAILABLE' });
  });

  it('converts normalized unique-code conflicts into 409 responses', async () => {
    tx.voucher.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Duplicate code', {
        code: 'P2002',
        clientVersion: '7.9.1',
      }),
    );
    await expect(
      service.create(actor, { ...definition, reason: 'Launch' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('resolves only active, in-window, applicable voucher codes', async () => {
    await expect(
      service.resolveForPricing(
        tx as never,
        ' stay10 ',
        packageId,
        'OVERNIGHT',
        new Date('2026-10-27T00:00:00Z'),
      ),
    ).resolves.toMatchObject({ id: record.id });
    tx.voucher.findUnique.mockResolvedValue({
      ...record,
      targets: [{ packageId: '18cad0fb-c0f6-4198-9715-0809d5d5de46' }],
    });
    await expect(
      service.resolveForPricing(tx as never, 'STAY10', packageId, 'OVERNIGHT'),
    ).rejects.toBeInstanceOf(BadRequestException);
    tx.voucher.findUnique.mockResolvedValue({
      ...record,
      startsAt: new Date('2026-10-28T00:00:00Z'),
    });
    await expect(
      service.resolveForPricing(
        tx as never,
        'STAY10',
        packageId,
        'OVERNIGHT',
        new Date('2026-10-27T00:00:00Z'),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
