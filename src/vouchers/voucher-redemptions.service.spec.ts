import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { VoucherRedemptionsService } from './voucher-redemptions.service';

const voucherId = '4da3afc6-497f-4a84-97ee-76f9769e1cb7';
const held = {
  id: 'redemption',
  voucherId,
  status: 'HELD' as const,
  checkoutHoldId: 'hold',
  reservationId: null,
  bookingChangeId: null,
  heldAt: new Date('2026-10-27T01:00:00Z'),
  consumedAt: null,
  releasedAt: null,
  releaseReason: null,
  createdAt: new Date('2026-10-27T01:00:00Z'),
};
const consumed = {
  ...held,
  status: 'CONSUMED' as const,
  reservationId: 'booking',
  consumedAt: new Date('2026-10-27T02:00:00Z'),
};

describe('VoucherRedemptionsService', () => {
  const tx = {
    $queryRaw: jest.fn(),
    voucher: {
      findUnique: jest.fn(),
    },
    voucherRedemption: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const service = new VoucherRedemptionsService();

  beforeEach(() => {
    jest.resetAllMocks();
    tx.$queryRaw.mockResolvedValue([{ id: voucherId }]);
    tx.voucher.findUnique.mockResolvedValue({ maxRedemptions: null });
    tx.voucherRedemption.count.mockResolvedValue(0);
    tx.voucherRedemption.findFirst.mockResolvedValue(null);
    tx.voucherRedemption.findUnique.mockResolvedValue(null);
    tx.voucherRedemption.create.mockResolvedValue(held);
    tx.voucherRedemption.update.mockResolvedValue(consumed);
    tx.voucherRedemption.findMany.mockResolvedValue([]);
  });

  it('validates availability without locking or consuming a code', async () => {
    await service.assertAvailable(tx as never, voucherId);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.voucherRedemption.create).not.toHaveBeenCalled();
    expect(tx.voucherRedemption.update).not.toHaveBeenCalled();
  });

  it.each([held, consumed])(
    'rejects an unavailable $status code',
    async (current) => {
      tx.voucher.findUnique.mockResolvedValue({ maxRedemptions: 1 });
      tx.voucherRedemption.count.mockResolvedValue(1);
      tx.voucherRedemption.findFirst.mockResolvedValue(current);
      await expect(
        service.assertAvailable(tx as never, voucherId),
      ).rejects.toBeInstanceOf(ConflictException);
    },
  );

  it('allows only the same reservation to reuse a consumed code during preview', async () => {
    tx.voucher.findUnique.mockResolvedValue({ maxRedemptions: 1 });
    tx.voucherRedemption.count.mockResolvedValue(1);
    tx.voucherRedemption.findFirst.mockImplementation(
      ({ where }: { where?: { reservationId?: string } }) =>
        where?.reservationId === 'booking' ? consumed : null,
    );
    await expect(
      service.assertAvailable(tx as never, voucherId, {
        reservationId: 'booking',
      }),
    ).resolves.toBeUndefined();
    await expect(
      service.assertAvailable(tx as never, voucherId, {
        reservationId: 'other',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('locks before creating a temporary claim and preserves the hold origin', async () => {
    await service.reserve(tx as never, voucherId, 'hold');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.voucher.findUnique.mock.invocationCallOrder[0],
    );
    expect(tx.voucherRedemption.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        voucherId,
        checkoutHoldId: 'hold',
        status: 'HELD',
        heldAt: expect.any(Date) as unknown,
      }) as unknown,
    });
  });

  it('replays a reservation of the same hold without a second claim', async () => {
    tx.voucherRedemption.findUnique.mockResolvedValue(held);
    await expect(
      service.reserve(tx as never, voucherId, 'hold'),
    ).resolves.toEqual(held);
    expect(tx.voucherRedemption.create).not.toHaveBeenCalled();
    expect(tx.voucherRedemption.update).not.toHaveBeenCalled();
  });

  it('prevents another hold from claiming the same code', async () => {
    tx.voucher.findUnique.mockResolvedValue({ maxRedemptions: 1 });
    tx.voucherRedemption.count.mockResolvedValue(1);
    tx.voucherRedemption.findFirst.mockResolvedValue(held);
    await expect(
      service.reserve(tx as never, voucherId, 'other'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'VOUCHER_ALREADY_HELD',
      }) as unknown,
    });
    expect(tx.voucherRedemption.create).not.toHaveBeenCalled();
  });

  it('uses a generic unavailable conflict for public claims', async () => {
    tx.voucher.findUnique.mockResolvedValue({ maxRedemptions: 1 });
    tx.voucherRedemption.count.mockResolvedValue(1);
    tx.voucherRedemption.findFirst.mockResolvedValue(consumed);
    await expect(
      service.assertAvailable(tx as never, voucherId, {}, 'PUBLIC'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'VOUCHER_UNAVAILABLE',
        message: 'Voucher code is unavailable; request a fresh quote',
      }) as unknown,
    });
    await expect(
      service.reserve(tx as never, voucherId, 'other', 'PUBLIC'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'VOUCHER_UNAVAILABLE',
      }) as unknown,
    });
  });

  it('retains a released attempt and requires a new hold for another claim', async () => {
    tx.voucherRedemption.findUnique.mockResolvedValue({
      ...held,
      status: 'RELEASED',
    });
    await expect(
      service.reserve(tx as never, voucherId, 'hold'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'VOUCHER_HOLD_RELEASED',
      }) as unknown,
    });
    expect(tx.voucherRedemption.create).not.toHaveBeenCalled();
  });

  it('consumes a held voucher only for its owning hold', async () => {
    tx.voucherRedemption.findUnique.mockImplementation(
      ({ where }: { where: { checkoutHoldId: string } }) =>
        where.checkoutHoldId === 'hold' ? held : null,
    );
    await expect(
      service.consume(tx as never, voucherId, 'booking', {
        checkoutHoldId: 'other',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    await service.consume(tx as never, voucherId, 'booking', {
      checkoutHoldId: 'hold',
    });
    expect(tx.voucherRedemption.update).toHaveBeenCalledWith({
      where: { id: held.id },
      data: {
        status: 'CONSUMED',
        reservationId: 'booking',
        bookingChangeId: undefined,
        consumedAt: expect.any(Date) as unknown,
      },
    });
    expect(tx.voucherRedemption.create).not.toHaveBeenCalled();
  });

  it('creates direct permanent claims for walk-ins and amendment replacements', async () => {
    await service.consume(tx as never, voucherId, 'booking', {
      bookingChangeId: 'change',
    });
    expect(tx.voucherRedemption.create).toHaveBeenCalledWith({
      data: {
        voucherId,
        reservationId: 'booking',
        bookingChangeId: 'change',
        status: 'CONSUMED',
        consumedAt: expect.any(Date) as unknown,
      },
    });
  });

  it('allows multiple permanent claims up to a finite limit', async () => {
    tx.voucher.findUnique.mockResolvedValue({ maxRedemptions: 2 });
    tx.voucherRedemption.count
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1);
    await service.consume(tx as never, voucherId, 'booking-one');
    await service.consume(tx as never, voucherId, 'booking-two');
    expect(tx.voucherRedemption.create).toHaveBeenCalledTimes(2);
  });

  it('allows repeated claims when the voucher has no limit', async () => {
    tx.voucher.findUnique.mockResolvedValue({ maxRedemptions: null });
    await service.consume(tx as never, voucherId, 'booking-one');
    await service.consume(tx as never, voucherId, 'booking-two');
    expect(tx.voucherRedemption.create).toHaveBeenCalledTimes(2);
    expect(tx.voucherRedemption.count).not.toHaveBeenCalled();
  });

  it('does not recreate a missing or released checkout claim during conversion', async () => {
    await expect(
      service.consume(tx as never, voucherId, 'booking', {
        checkoutHoldId: 'hold',
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'VOUCHER_HOLD_RELEASED',
      }) as unknown,
    });
    expect(tx.voucherRedemption.create).not.toHaveBeenCalled();
  });

  it('replays permanent consumption only for the original reservation', async () => {
    tx.voucher.findUnique.mockResolvedValue({ maxRedemptions: 1 });
    tx.voucherRedemption.count.mockResolvedValue(1);
    tx.voucherRedemption.findFirst.mockImplementation(
      ({ where }: { where: { reservationId?: string } }) =>
        where.reservationId === 'booking' ? consumed : null,
    );
    await expect(
      service.consume(tx as never, voucherId, 'booking'),
    ).resolves.toEqual(consumed);
    await expect(
      service.consume(tx as never, voucherId, 'other'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'VOUCHER_ALREADY_CONSUMED',
      }) as unknown,
    });
    expect(tx.voucherRedemption.create).not.toHaveBeenCalled();
    expect(tx.voucherRedemption.update).not.toHaveBeenCalled();
  });

  it('releases held attempts with a reason and never updates consumed attempts', async () => {
    tx.voucherRedemption.findMany.mockResolvedValue([
      { id: held.id, voucherId },
    ]);
    await service.releaseForCheckoutHolds(
      tx as never,
      ['hold'],
      ' Payment rejected ',
    );
    expect(tx.voucherRedemption.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { checkoutHoldId: { in: ['hold'] }, status: 'HELD' },
        orderBy: { voucherId: 'asc' },
      }),
    );
    expect(tx.voucherRedemption.updateMany).toHaveBeenCalledWith({
      where: { id: held.id, status: 'HELD' },
      data: {
        status: 'RELEASED',
        releasedAt: expect.any(Date) as unknown,
        releaseReason: 'Payment rejected',
      },
    });
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.voucherRedemption.updateMany.mock.invocationCallOrder[0],
    );
  });

  it('rejects missing release reasons and skips empty release sets', async () => {
    await service.releaseForCheckoutHolds(tx as never, [], '');
    await expect(
      service.releaseForCheckoutHolds(tx as never, ['hold'], ' '),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.voucherRedemption.updateMany).not.toHaveBeenCalled();
  });

  it('releases held claims whose checkout windows have expired', async () => {
    tx.voucherRedemption.findMany
      .mockResolvedValueOnce([{ checkoutHoldId: 'hold' }])
      .mockResolvedValueOnce([{ id: held.id, voucherId }]);
    await service.releaseExpiredCheckoutHolds(
      tx as never,
      new Date('2030-01-01T00:00:00.000Z'),
    );
    expect(tx.voucherRedemption.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: held.id, status: 'HELD' },
        data: expect.objectContaining({
          status: 'RELEASED',
          releaseReason: 'Checkout hold expired during voucher reconciliation',
        }) as unknown,
      }) as unknown,
    );
  });

  it('maps a last-authority unique-index race to an unavailable-code conflict', async () => {
    tx.voucherRedemption.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Single-use claim exists', {
        code: 'P2002',
        clientVersion: '7.9.1',
      }),
    );
    await expect(
      service.reserve(tx as never, voucherId, 'hold'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'VOUCHER_UNAVAILABLE',
      }) as unknown,
    });
  });

  it('refuses to claim a voucher that disappeared before its row lock', async () => {
    tx.$queryRaw.mockResolvedValue([]);
    await expect(
      service.reserve(tx as never, voucherId, 'hold'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.voucherRedemption.findFirst).not.toHaveBeenCalled();
    expect(tx.voucherRedemption.create).not.toHaveBeenCalled();
  });
});
