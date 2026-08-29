import { Injectable } from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import type { Prisma, ResortSetting } from '../generated/prisma/client';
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
      const before = await this.get(transaction);
      const after = await transaction.resortSetting.update({
        where: { id: 1 },
        data: dto,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'RESORT_SETTINGS_UPDATED',
          targetType: 'RESORT_SETTINGS',
          targetId: '1',
          details: {
            before: this.values(before),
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
      dayTourDailyCapacity: settings.dayTourDailyCapacity,
      reservationDepositPercentage: settings.reservationDepositPercentage,
      reservationPaymentWindowHours: settings.reservationPaymentWindowHours,
    };
  }

  private toResponse(settings: ResortSetting): ResortSettingsResponseDto {
    return {
      ...this.values(settings),
      updatedAt: settings.updatedAt.toISOString(),
    };
  }
}
