import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadRequestException,
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import {
  ReservationOccupantCategory,
  ReservationStatus,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  OccupantRegistrationResponseDto,
  LookupPublicOccupantsDto,
  ReplacePublicOccupantsDto,
  ReplaceReservationOccupantsDto,
} from './dto/occupants.dto';

const occupantSelect = {
  id: true,
  firstName: true,
  lastName: true,
  category: true,
  dateOfBirth: true,
  email: true,
  phone: true,
  position: true,
} satisfies Prisma.ReservationOccupantSelect;

const registrationSelect = {
  id: true,
  bookingReference: true,
  guestCount: true,
  startDate: true,
  status: true,
  occupants: {
    select: occupantSelect,
    orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
  },
} satisfies Prisma.ReservationSelect;

type RegistrationRecord = Prisma.ReservationGetPayload<{
  select: typeof registrationSelect;
}>;

@Injectable()
export class OccupantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async findByReservationId(
    reservationId: string,
  ): Promise<OccupantRegistrationResponseDto> {
    const record = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      select: registrationSelect,
    });
    if (!record) throw new NotFoundException('Reservation not found');
    return this.toResponse(record);
  }

  async replaceForStaff(
    actor: AccessTokenPayload,
    reservationId: string,
    dto: ReplaceReservationOccupantsDto,
    context: SessionContext,
  ): Promise<OccupantRegistrationResponseDto> {
    return this.replace(reservationId, dto, context, actor.sub);
  }

  async findPublic(
    dto: LookupPublicOccupantsDto,
  ): Promise<OccupantRegistrationResponseDto> {
    const record = await this.prisma.reservation.findFirst({
      where: {
        bookingReference: dto.bookingReference,
      },
      select: registrationSelect,
    });
    if (!record) throw new NotFoundException('Reservation not found');
    return this.toResponse(record);
  }

  async replacePublic(
    dto: ReplacePublicOccupantsDto,
    context: SessionContext,
  ): Promise<OccupantRegistrationResponseDto> {
    const reservation = await this.prisma.reservation.findFirst({
      where: {
        bookingReference: dto.bookingReference,
        contactEmail: dto.email,
      },
      select: { id: true },
    });
    if (!reservation) throw new NotFoundException('Reservation not found');
    return this.replace(reservation.id, dto, context);
  }

  private async replace(
    reservationId: string,
    dto: ReplaceReservationOccupantsDto,
    context: SessionContext,
    actorUserId?: string,
  ): Promise<OccupantRegistrationResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${reservationId}`}, 0))::text AS lock`,
      );
      const before = await transaction.reservation.findUnique({
        where: { id: reservationId },
        select: registrationSelect,
      });
      if (!before) throw new NotFoundException('Reservation not found');
      this.assertReplaceAllowed(before, dto, actorUserId);
      const existing = before.occupants.map((occupant) => ({
        firstName: occupant.firstName,
        lastName: occupant.lastName,
        category: occupant.category,
        dateOfBirth: occupant.dateOfBirth?.toISOString().slice(0, 10) ?? null,
        email: occupant.email,
        phone: occupant.phone,
      }));
      const desired = dto.occupants.map((occupant) => ({
        firstName: occupant.firstName,
        lastName: occupant.lastName,
        category: occupant.category,
        dateOfBirth: occupant.dateOfBirth ?? null,
        email: occupant.email ?? null,
        phone: occupant.phone ?? null,
      }));
      const occupantsChanged =
        JSON.stringify(existing) !== JSON.stringify(desired);

      await transaction.reservationOccupant.deleteMany({
        where: { reservationId },
      });
      if (dto.occupants.length > 0) {
        await transaction.reservationOccupant.createMany({
          data: dto.occupants.map((occupant, position) => ({
            reservationId,
            firstName: occupant.firstName,
            lastName: occupant.lastName,
            category: occupant.category,
            dateOfBirth: occupant.dateOfBirth
              ? this.toDatabaseDate(occupant.dateOfBirth)
              : null,
            email: occupant.email ?? null,
            phone: occupant.phone ?? null,
            position,
          })),
        });
      }

      const after = await transaction.reservation.findUnique({
        where: { id: reservationId },
        select: registrationSelect,
      });
      if (!after) throw new NotFoundException('Reservation not found');
      await this.audit.record(
        {
          actorUserId,
          action: 'reservation.occupants_replaced',
          targetType: 'RESERVATION',
          targetId: reservationId,
          details: {
            beforeCount: before.occupants.length,
            afterCount: after.occupants.length,
            complete: after.occupants.length === after.guestCount,
          },
          context,
        },
        transaction,
      );
      if (occupantsChanged)
        await this.notifications?.publish(transaction, {
          actorUserId,
          action: 'reservation.occupants_replaced',
          targetType: 'RESERVATION',
          targetId: reservationId,
          details: {
            beforeCount: before.occupants.length,
            afterCount: after.occupants.length,
            complete: after.occupants.length === after.guestCount,
          },
        });
      return this.toResponse(after);
    });
  }

  private assertReplaceAllowed(
    reservation: RegistrationRecord,
    dto: ReplaceReservationOccupantsDto,
    actorUserId?: string,
  ): void {
    if (
      reservation.status === ReservationStatus.REJECTED ||
      reservation.status === ReservationStatus.CANCELLED
    ) {
      throw new BadRequestException(
        'Rejected or cancelled reservations cannot update occupants',
      );
    }
    if (
      reservation.status === ReservationStatus.EXPIRED ||
      reservation.status === ReservationStatus.CHECKED_OUT
    ) {
      throw new BadRequestException(
        'Finished reservations cannot update occupants',
      );
    }
    if (
      reservation.status === ReservationStatus.CHECKED_IN &&
      (!actorUserId || dto.occupants.length !== reservation.guestCount)
    ) {
      throw new BadRequestException(
        'Active stays require a complete guest list and staff-only corrections',
      );
    }
    if (dto.occupants.length > reservation.guestCount) {
      throw new BadRequestException(
        'Occupant count cannot exceed the reservation guest count',
      );
    }

    dto.occupants.forEach((occupant, index) => {
      if (!occupant.dateOfBirth) return;
      const age = this.ageOnDate(
        this.toDatabaseDate(occupant.dateOfBirth),
        reservation.startDate,
      );
      const expected =
        age >= 18
          ? ReservationOccupantCategory.ADULT
          : ReservationOccupantCategory.MINOR;
      if (occupant.category !== expected) {
        throw new BadRequestException(
          `Occupant ${index + 1} category does not match date of birth on the reservation start date`,
        );
      }
    });
  }

  private ageOnDate(dateOfBirth: Date, onDate: Date): number {
    let age = onDate.getUTCFullYear() - dateOfBirth.getUTCFullYear();
    const beforeBirthday =
      onDate.getUTCMonth() < dateOfBirth.getUTCMonth() ||
      (onDate.getUTCMonth() === dateOfBirth.getUTCMonth() &&
        onDate.getUTCDate() < dateOfBirth.getUTCDate());
    if (beforeBirthday) age -= 1;
    return age;
  }

  private toResponse(
    record: RegistrationRecord,
  ): OccupantRegistrationResponseDto {
    return {
      bookingReference: record.bookingReference,
      expectedCount: record.guestCount,
      registeredCount: record.occupants.length,
      complete: record.occupants.length === record.guestCount,
      occupants: record.occupants.map((occupant) => ({
        id: occupant.id,
        firstName: occupant.firstName,
        lastName: occupant.lastName,
        category: occupant.category,
        dateOfBirth: occupant.dateOfBirth
          ? this.toDateString(occupant.dateOfBirth)
          : null,
        email: occupant.email,
        phone: occupant.phone,
      })),
    };
  }

  private toDatabaseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}
