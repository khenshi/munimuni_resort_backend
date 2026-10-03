import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  GuestProfileDetailResponseDto,
  GuestProfileListResponseDto,
  GuestProfileResponseDto,
  ListGuestsQueryDto,
  UpdateGuestProfileDto,
} from './dto/guests.dto';

const guestSummarySelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  address: true,
  reservations: {
    select: { createdAt: true },
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    take: 1,
  },
  _count: { select: { reservations: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.GuestProfileSelect;

const guestDetailSelect = {
  ...guestSummarySelect,
  reservations: {
    select: {
      id: true,
      bookingReference: true,
      bookingType: true,
      packageName: true,
      startDate: true,
      endDate: true,
      guestCount: true,
      status: true,
      totalAmount: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  },
} satisfies Prisma.GuestProfileSelect;

type GuestSummary = Prisma.GuestProfileGetPayload<{
  select: typeof guestSummarySelect;
}>;
@Injectable()
export class GuestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(
    query: ListGuestsQueryDto,
  ): Promise<GuestProfileListResponseDto> {
    const where: Prisma.GuestProfileWhereInput = query.search
      ? {
          OR: [
            { firstName: { contains: query.search, mode: 'insensitive' } },
            { lastName: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
            { phone: { contains: query.search } },
          ],
        }
      : {};
    const [records, total] = await this.prisma.$transaction([
      this.prisma.guestProfile.findMany({
        where,
        select: guestSummarySelect,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.guestProfile.count({ where }),
    ]);

    return {
      data: records.map((record) => this.toSummary(record)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findOne(id: string): Promise<GuestProfileDetailResponseDto> {
    const record = await this.prisma.guestProfile.findUnique({
      where: { id },
      select: guestDetailSelect,
    });
    if (!record) throw new NotFoundException('Guest profile not found');

    return {
      ...this.toSummary(record),
      reservations: record.reservations.map((reservation) => ({
        ...reservation,
        bookingType: reservation.bookingType ?? 'ADVANCE_RESERVATION',
        startDate: this.toDateString(reservation.startDate),
        endDate: this.toDateString(reservation.endDate),
        totalAmount: reservation.totalAmount.toFixed(2),
        createdAt: reservation.createdAt.toISOString(),
      })),
    };
  }

  async update(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateGuestProfileDto,
    context: SessionContext,
  ): Promise<GuestProfileResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const before = await transaction.guestProfile.findUnique({
          where: { id },
          select: guestSummarySelect,
        });
        if (!before) throw new NotFoundException('Guest profile not found');

        const changedFields = this.changedFields(before, dto);
        if (changedFields.length === 0) return this.toSummary(before);

        const after = await transaction.guestProfile.update({
          where: { id },
          data: dto,
          select: guestSummarySelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'guest.profile_updated',
            targetType: 'GUEST_PROFILE',
            targetId: id,
            details: { changedFields },
            context,
          },
          transaction,
        );
        return this.toSummary(after);
      });
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Another guest profile uses this email and phone',
        );
      }
      throw error;
    }
  }

  private toSummary(record: GuestSummary): GuestProfileResponseDto {
    return {
      id: record.id,
      firstName: record.firstName,
      lastName: record.lastName,
      email: record.email,
      phone: record.phone,
      address: record.address,
      reservationCount: record._count.reservations,
      lastReservationAt:
        record.reservations[0]?.createdAt.toISOString() ?? null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private changedFields(
    before: GuestSummary,
    dto: UpdateGuestProfileDto,
  ): string[] {
    return (['firstName', 'lastName', 'email', 'phone', 'address'] as const)
      .filter(
        (field) => dto[field] !== undefined && dto[field] !== before[field],
      )
      .sort();
  }

  private toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}
