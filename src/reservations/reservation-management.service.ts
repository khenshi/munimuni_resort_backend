import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { ReservationStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  ListReservationsQueryDto,
  StaffReservationListResponseDto,
  StaffReservationResponseDto,
  UpdateReservationNotesDto,
  UpdateReservationStatusDto,
} from './dto/reservations.dto';

const staffReservationSelect = {
  id: true,
  bookingReference: true,
  status: true,
  packageId: true,
  packageName: true,
  packageType: true,
  pricingMode: true,
  startDate: true,
  endDate: true,
  guestCount: true,
  contactFirstName: true,
  contactLastName: true,
  contactEmail: true,
  contactPhone: true,
  specialRequests: true,
  internalNotes: true,
  packageBasePrice: true,
  entrancePricePerGuest: true,
  includedGuests: true,
  chargedEntranceGuestCount: true,
  packageSubtotal: true,
  entranceSubtotal: true,
  totalAmount: true,
  inclusions: {
    select: { text: true },
    orderBy: { position: 'asc' as const },
  },
  accommodationRequirements: {
    select: {
      accommodationTypeId: true,
      accommodationTypeName: true,
      maxGuestsPerUnit: true,
      quantity: true,
    },
    orderBy: { accommodationTypeName: 'asc' as const },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ReservationSelect;

type StaffReservationRecord = Prisma.ReservationGetPayload<{
  select: typeof staffReservationSelect;
}>;

const ALLOWED_STATUS_TRANSITIONS: Record<
  ReservationStatus,
  readonly ReservationStatus[]
> = {
  PENDING: [
    ReservationStatus.CONFIRMED,
    ReservationStatus.REJECTED,
    ReservationStatus.CANCELLED,
  ],
  CONFIRMED: [ReservationStatus.CANCELLED],
  REJECTED: [],
  CANCELLED: [],
};

@Injectable()
export class ReservationManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(
    query: ListReservationsQueryDto,
  ): Promise<StaffReservationListResponseDto> {
    const where: Prisma.ReservationWhereInput = {
      status: query.status,
      packageType: query.type,
      startDate:
        query.from || query.to
          ? {
              gte: query.from ? this.toDatabaseDate(query.from) : undefined,
              lte: query.to ? this.toDatabaseDate(query.to) : undefined,
            }
          : undefined,
      OR: query.search
        ? [
            {
              bookingReference: {
                contains: query.search,
                mode: 'insensitive',
              },
            },
            { packageName: { contains: query.search, mode: 'insensitive' } },
            {
              contactFirstName: {
                contains: query.search,
                mode: 'insensitive',
              },
            },
            {
              contactLastName: {
                contains: query.search,
                mode: 'insensitive',
              },
            },
            { contactEmail: { contains: query.search, mode: 'insensitive' } },
            { contactPhone: { contains: query.search } },
          ]
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.reservation.findMany({
        where,
        select: staffReservationSelect,
        orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.reservation.count({ where }),
    ]);
    return {
      data: records.map((record) => this.toResponse(record)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findOne(id: string): Promise<StaffReservationResponseDto> {
    const record = await this.prisma.reservation.findUnique({
      where: { id },
      select: staffReservationSelect,
    });
    if (!record) throw new NotFoundException('Reservation not found');
    return this.toResponse(record);
  }

  async updateStatus(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateReservationStatusDto,
    context: SessionContext,
  ): Promise<StaffReservationResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockReservation(transaction, id);
      const before = await transaction.reservation.findUnique({
        where: { id },
        select: staffReservationSelect,
      });
      if (!before) throw new NotFoundException('Reservation not found');
      if (before.status === dto.status) return this.toResponse(before);
      if (!ALLOWED_STATUS_TRANSITIONS[before.status].includes(dto.status)) {
        throw new BadRequestException(
          `Reservation cannot move from ${before.status} to ${dto.status}`,
        );
      }

      const after = await transaction.reservation.update({
        where: { id },
        data: { status: dto.status },
        select: staffReservationSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'RESERVATION_STATUS_UPDATED',
          targetType: 'RESERVATION',
          targetId: id,
          details: { before: before.status, after: after.status },
          context,
        },
        transaction,
      );
      return this.toResponse(after);
    });
  }

  async updateNotes(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateReservationNotesDto,
    context: SessionContext,
  ): Promise<StaffReservationResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockReservation(transaction, id);
      const before = await transaction.reservation.findUnique({
        where: { id },
        select: staffReservationSelect,
      });
      if (!before) throw new NotFoundException('Reservation not found');

      const after = await transaction.reservation.update({
        where: { id },
        data: { internalNotes: dto.internalNotes },
        select: staffReservationSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'RESERVATION_NOTES_UPDATED',
          targetType: 'RESERVATION',
          targetId: id,
          details: {
            changed: before.internalNotes !== after.internalNotes,
            cleared: after.internalNotes === null,
          },
          context,
        },
        transaction,
      );
      return this.toResponse(after);
    });
  }

  private async lockReservation(
    transaction: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${id}`}, 0))`,
    );
  }

  private toResponse(
    record: StaffReservationRecord,
  ): StaffReservationResponseDto {
    return {
      id: record.id,
      bookingReference: record.bookingReference,
      status: record.status,
      package: {
        id: record.packageId,
        name: record.packageName,
        type: record.packageType,
        pricingMode: record.pricingMode,
        basePrice: record.packageBasePrice?.toFixed(2) ?? null,
        entrancePricePerGuest: record.entrancePricePerGuest?.toFixed(2) ?? null,
        includedGuests: record.includedGuests,
        inclusions: record.inclusions.map(({ text }) => text),
        accommodationRequirements: record.accommodationRequirements,
      },
      stay: {
        startDate: this.toDateString(record.startDate),
        endDate: this.toDateString(record.endDate),
        guestCount: record.guestCount,
      },
      contact: {
        firstName: record.contactFirstName,
        lastName: record.contactLastName,
        email: record.contactEmail,
        phone: record.contactPhone,
      },
      specialRequests: record.specialRequests,
      internalNotes: record.internalNotes,
      pricing: {
        chargedEntranceGuestCount: record.chargedEntranceGuestCount,
        packageSubtotal: record.packageSubtotal.toFixed(2),
        entranceSubtotal: record.entranceSubtotal.toFixed(2),
        totalAmount: record.totalAmount.toFixed(2),
      },
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toDatabaseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}
