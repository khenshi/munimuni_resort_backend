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
    const current = await this.active(tx, voucherId);
    if (current && !this.belongsTo(current, owner))
      this.unavailable(current, audience);
  }

  async reserve(
    tx: Prisma.TransactionClient,
    voucherId: string,
    checkoutHoldId: string,
    audience: VoucherAudience = 'STAFF',
  ): Promise<Redemption> {
    await this.lock(tx, voucherId);
    const current = await this.active(tx, voucherId);
    if (current) {
      if (current.checkoutHoldId === checkoutHoldId) return current;
      this.unavailable(current, audience);
    }
    const previous = await tx.voucherRedemption.findUnique({
      where: { checkoutHoldId },
    });
    if (previous)
      throw new ConflictException({
        code: 'VOUCHER_HOLD_RELEASED',
        message:
          'The voucher reservation was released; create a new checkout hold',
      });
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
    const current = await this.active(tx, voucherId);
    if (current?.status === 'CONSUMED') {
      if (current.reservationId === reservationId) return current;
      this.unavailable(current);
    }
    if (current) {
      if (
        !origin.checkoutHoldId ||
        current.checkoutHoldId !== origin.checkoutHoldId
      )
        this.unavailable(current);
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
    if (origin.checkoutHoldId)
      throw new ConflictException({
        code: 'VOUCHER_HOLD_RELEASED',
        message:
          'The voucher reservation is unavailable; create a new checkout hold',
      });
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
    });
  }

  private belongsTo(current: Redemption, owner: Owner) {
    return (
      (current.status === 'CONSUMED' &&
        owner.reservationId !== undefined &&
        current.reservationId === owner.reservationId) ||
      (current.status === 'HELD' &&
        owner.checkoutHoldId !== undefined &&
        current.checkoutHoldId === owner.checkoutHoldId)
    );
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
    current: Redemption,
    audience: VoucherAudience = 'STAFF',
  ): never {
    if (audience === 'PUBLIC')
      throw new ConflictException({
        code: 'VOUCHER_UNAVAILABLE',
        message: 'Voucher code is unavailable; request a fresh quote',
      });
    throw new ConflictException({
      code:
        current.status === 'CONSUMED'
          ? 'VOUCHER_ALREADY_CONSUMED'
          : 'VOUCHER_ALREADY_HELD',
      message:
        current.status === 'CONSUMED'
          ? 'Voucher code has already been used'
          : 'Voucher code is currently reserved; try another code or retry later',
    });
  }
}
