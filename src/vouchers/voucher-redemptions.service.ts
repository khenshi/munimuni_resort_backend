import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';

type Owner = { reservationId?: string; checkoutHoldId?: string };
type ConsumeOrigin = { checkoutHoldId?: string; bookingChangeId?: string };
type Redemption = Prisma.VoucherRedemptionGetPayload<object>;
export type VoucherAudience = 'PUBLIC' | 'STAFF';

@Injectable()
export class VoucherRedemptionsService {
  async assertAvailable(
    tx: Prisma.TransactionClient,
    voucherId: string,
    owner: Owner = {},
    audience: VoucherAudience = 'STAFF',
  ): Promise<void> {
    const capacity = await this.capacity(tx, voucherId);
    if (
      capacity.maxRedemptions === null ||
      capacity.activeCount < capacity.maxRedemptions
    )
      return;
    if (await this.belongsTo(tx, voucherId, owner)) return;
    const current = await this.active(tx, voucherId);
    this.unavailable(current?.status ?? 'CONSUMED', audience);
  }

  async reserve(
    tx: Prisma.TransactionClient,
    voucherId: string,
    checkoutHoldId: string,
    audience: VoucherAudience = 'STAFF',
  ): Promise<Redemption> {
    await this.lock(tx, voucherId);
    const previous = await tx.voucherRedemption.findUnique({
      where: { checkoutHoldId },
    });
    if (previous) {
      if (previous.voucherId === voucherId && previous.status === 'HELD')
        return previous;
      throw new ConflictException({
        code: 'VOUCHER_HOLD_RELEASED',
        message:
          'The voucher reservation was released; create a new checkout hold',
      });
    }
    const capacity = await this.capacity(tx, voucherId);
    if (
      capacity.maxRedemptions !== null &&
      capacity.activeCount >= capacity.maxRedemptions
    ) {
      const current = await this.active(tx, voucherId);
      this.unavailable(current?.status ?? 'CONSUMED', audience);
    }
    return this.create(tx, {
      voucherId,
      checkoutHoldId,
      status: 'HELD',
      heldAt: new Date(),
    });
  }

  async consume(
    tx: Prisma.TransactionClient,
    voucherId: string,
    reservationId: string,
    origin: ConsumeOrigin = {},
  ): Promise<Redemption> {
    await this.lock(tx, voucherId);
    if (origin.checkoutHoldId) {
      const current = await tx.voucherRedemption.findUnique({
        where: { checkoutHoldId: origin.checkoutHoldId },
      });
      if (!current || current.voucherId !== voucherId)
        throw new ConflictException({
          code: 'VOUCHER_HOLD_RELEASED',
          message:
            'The voucher reservation is unavailable; create a new checkout hold',
        });
      if (current.status === 'CONSUMED') {
        if (current.reservationId === reservationId) return current;
        this.unavailable(current.status);
      }
      if (current.status !== 'HELD')
        throw new ConflictException({
          code: 'VOUCHER_HOLD_RELEASED',
          message:
            'The voucher reservation is unavailable; create a new checkout hold',
        });
      return tx.voucherRedemption.update({
        where: { id: current.id },
        data: {
          status: 'CONSUMED',
          reservationId,
          bookingChangeId: origin.bookingChangeId,
          consumedAt: new Date(),
        },
      });
    }
    const previous = await tx.voucherRedemption.findFirst({
      where: { voucherId, status: 'CONSUMED', reservationId },
    });
    if (previous) return previous;
    const capacity = await this.capacity(tx, voucherId);
    if (
      capacity.maxRedemptions !== null &&
      capacity.activeCount >= capacity.maxRedemptions
    ) {
      const current = await this.active(tx, voucherId);
      this.unavailable(current?.status ?? 'CONSUMED');
    }
    return this.create(tx, {
      voucherId,
      reservationId,
      bookingChangeId: origin.bookingChangeId,
      status: 'CONSUMED',
      consumedAt: new Date(),
    });
  }

  async releaseForCheckoutHolds(
    tx: Prisma.TransactionClient,
    checkoutHoldIds: string[],
    reason: string,
  ): Promise<void> {
    if (!checkoutHoldIds.length) return;
    if (!reason.trim() || reason.trim().length > 500)
      throw new BadRequestException(
        'A release reason of up to 500 characters is required',
      );
    const candidates = await tx.voucherRedemption.findMany({
      where: { checkoutHoldId: { in: checkoutHoldIds }, status: 'HELD' },
      orderBy: { voucherId: 'asc' },
      select: { id: true, voucherId: true },
    });
    for (const candidate of candidates) {
      await this.lock(tx, candidate.voucherId);
      await tx.voucherRedemption.updateMany({
        where: { id: candidate.id, status: 'HELD' },
        data: {
          status: 'RELEASED',
          releasedAt: new Date(),
          releaseReason: reason.trim(),
        },
      });
    }
  }

  async releaseExpiredCheckoutHolds(
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<void> {
    const stale = await tx.voucherRedemption.findMany({
      where: {
        status: 'HELD',
        checkoutHold: { status: 'ACTIVE', expiresAt: { lte: now } },
      },
      select: { checkoutHoldId: true },
      orderBy: { checkoutHoldId: 'asc' },
    });
    await this.releaseForCheckoutHolds(
      tx,
      stale.flatMap(({ checkoutHoldId }) =>
        checkoutHoldId ? [checkoutHoldId] : [],
      ),
      'Checkout hold expired during voucher reconciliation',
    );
  }

  private active(tx: Prisma.TransactionClient, voucherId: string) {
    return tx.voucherRedemption.findFirst({
      where: { voucherId, status: { in: ['HELD', 'CONSUMED'] } },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async belongsTo(
    tx: Prisma.TransactionClient,
    voucherId: string,
    owner: Owner,
  ) {
    if (owner.reservationId !== undefined)
      return Boolean(
        await tx.voucherRedemption.findFirst({
          where: {
            voucherId,
            status: 'CONSUMED',
            reservationId: owner.reservationId,
          },
          select: { id: true },
        }),
      );
    if (owner.checkoutHoldId !== undefined)
      return Boolean(
        await tx.voucherRedemption.findFirst({
          where: {
            voucherId,
            status: 'HELD',
            checkoutHoldId: owner.checkoutHoldId,
          },
          select: { id: true },
        }),
      );
    return false;
  }

  private async capacity(tx: Prisma.TransactionClient, voucherId: string) {
    const voucher = await tx.voucher.findUnique({
      where: { id: voucherId },
      select: { maxRedemptions: true },
    });
    if (!voucher)
      throw new ConflictException({
        code: 'VOUCHER_UNAVAILABLE',
        message: 'Voucher code is unavailable',
      });
    if (voucher.maxRedemptions === null)
      return { maxRedemptions: null, activeCount: 0 };
    const activeCount = await tx.voucherRedemption.count({
      where: {
        voucherId,
        status: { in: ['HELD', 'CONSUMED'] },
      },
    });
    return { maxRedemptions: voucher.maxRedemptions, activeCount };
  }

  private async lock(tx: Prisma.TransactionClient, voucherId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM vouchers WHERE id = ${voucherId}::uuid FOR UPDATE
    `;
    if (!rows.length)
      throw new ConflictException({
        code: 'VOUCHER_UNAVAILABLE',
        message: 'Voucher code is unavailable',
      });
  }

  private async create(
    tx: Prisma.TransactionClient,
    data: Prisma.VoucherRedemptionUncheckedCreateInput,
  ): Promise<Redemption> {
    try {
      return await tx.voucherRedemption.create({ data });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException({
          code: 'VOUCHER_UNAVAILABLE',
          message: 'Voucher code is unavailable; request a fresh quote',
        });
      throw error;
    }
  }

  private unavailable(
    status: string,
    audience: VoucherAudience = 'STAFF',
  ): never {
    if (audience === 'PUBLIC')
      throw new ConflictException({
        code: 'VOUCHER_UNAVAILABLE',
        message: 'Voucher code is unavailable; request a fresh quote',
      });
    throw new ConflictException({
      code:
        status === 'CONSUMED'
          ? 'VOUCHER_ALREADY_CONSUMED'
          : 'VOUCHER_ALREADY_HELD',
      message:
        status === 'CONSUMED'
          ? 'Voucher code has already been used'
          : 'Voucher code is currently reserved; try another code or retry later',
    });
  }
}
