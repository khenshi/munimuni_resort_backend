import { BadRequestException, Injectable } from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import type { Prisma, ResortSetting } from '../generated/prisma/client';
import {
  BookingExtraEffect,
  BookingExtraStatus,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ResortSettingsResponseDto,
  UpdateResortSettingsDto,
} from './dto/settings.dto';

type SettingsDatabase = Pick<Prisma.TransactionClient, 'resortSetting'>;

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  get(database: SettingsDatabase = this.prisma): Promise<ResortSetting> {
    return database.resortSetting.findUniqueOrThrow({
      where: { id: 1 },
    });
  }

  async findOne(): Promise<ResortSettingsResponseDto> {
    return this.toResponse(await this.get());
  }

  async update(
    actor: AccessTokenPayload,
    dto: UpdateResortSettingsDto,
    context: SessionContext,
  ): Promise<ResortSettingsResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      // Serialize partial updates so concurrent edits cannot jointly invert the window.
      await transaction.$queryRaw`SELECT id FROM resort_settings WHERE id = 1 FOR UPDATE`;
      const current = await this.get(transaction);
      if (
        (dto.dayTourCheckInTime ?? current.dayTourCheckInTime) >=
        (dto.dayTourCheckOutTime ?? current.dayTourCheckOutTime)
      ) {
        throw new BadRequestException(
          'Day-tour check-in must be before check-out',
        );
      }
      if (
        (dto.rentalOpeningTime ?? current.rentalOpeningTime) >=
        (dto.rentalCutoffTime ?? current.rentalCutoffTime)
      ) {
        throw new BadRequestException('Rental opening must be before cutoff');
      }
      const overnightCheckInTime =
        dto.overnightCheckInTime ?? current.overnightCheckInTime;
      const overnightCheckOutTime =
        dto.overnightCheckOutTime ?? current.overnightCheckOutTime;
      const conflictingExtra = await transaction.bookingExtra.findFirst({
        where: {
          status: BookingExtraStatus.ACTIVE,
          effect: BookingExtraEffect.EARLY_CHECK_IN,
          OR: [
            { earlyCheckInTime: { gte: overnightCheckInTime } },
            { earlyCheckInTime: { gte: overnightCheckOutTime } },
          ],
        },
        select: { name: true },
      });
      if (conflictingExtra) {
        throw new BadRequestException(
          `Overnight schedule conflicts with active booking extra: ${conflictingExtra.name}`,
        );
      }
      const after = await transaction.resortSetting.update({
        where: { id: 1 },
        data: {
          bookingChangeFee: dto.bookingChangeFee,
          bookingCancellationFee: dto.bookingCancellationFee,
          bookingChangeCutoffDays: dto.bookingChangeCutoffDays,
          bookingCancellationCutoffDays: dto.bookingCancellationCutoffDays,
          bookingChangePaymentWindowMinutes:
            dto.bookingChangePaymentWindowMinutes,
          rentalOpeningTime: dto.rentalOpeningTime,
          rentalCutoffTime: dto.rentalCutoffTime,
          checkoutHoldMinutes: dto.checkoutHoldMinutes,
          dayTourDailyCapacity: dto.dayTourDailyCapacity,
          overnightCheckInTime: dto.overnightCheckInTime,
          overnightCheckOutTime: dto.overnightCheckOutTime,
          dayTourCheckInTime: dto.dayTourCheckInTime,
          dayTourCheckOutTime: dto.dayTourCheckOutTime,
          reservationDownpaymentPercentage:
            dto.reservationDownpaymentPercentage,
        },
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'RESORT_SETTINGS_UPDATED',
          targetType: 'RESORT_SETTINGS',
          targetId: '1',
          details: {
            before: this.values(current),
            after: this.values(after),
          },
          context,
        },
        transaction,
      );
      return this.toResponse(after);
    });
  }

  private values(settings: ResortSetting) {
    return {
      bookingChangeFee: settings.bookingChangeFee?.toFixed(2) ?? '0.00',
      bookingCancellationFee:
        settings.bookingCancellationFee?.toFixed(2) ?? '0.00',
      bookingChangeCutoffDays: settings.bookingChangeCutoffDays,
      bookingCancellationCutoffDays: settings.bookingCancellationCutoffDays,
      bookingChangePaymentWindowMinutes:
        settings.bookingChangePaymentWindowMinutes,
      rentalOpeningTime: settings.rentalOpeningTime,
      rentalCutoffTime: settings.rentalCutoffTime,
      checkoutHoldMinutes: settings.checkoutHoldMinutes,
      dayTourDailyCapacity: settings.dayTourDailyCapacity,
      overnightCheckInTime: settings.overnightCheckInTime,
      overnightCheckOutTime: settings.overnightCheckOutTime,
      dayTourCheckInTime: settings.dayTourCheckInTime,
      dayTourCheckOutTime: settings.dayTourCheckOutTime,
      reservationDownpaymentPercentage:
        settings.reservationDownpaymentPercentage,
    };
  }

  private toResponse(settings: ResortSetting): ResortSettingsResponseDto {
    return {
      ...this.values(settings),
      updatedAt: settings.updatedAt.toISOString(),
    };
  }
}
