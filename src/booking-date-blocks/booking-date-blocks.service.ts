import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {
  BookingDateBlockStatus,
  ReservationStatus,
} from '../generated/prisma/enums';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  BookingDateBlockResponse,
  BookingDateBlockConflict,
  CreateBookingDateBlockDto,
  ListBookingDateBlocksQueryDto,
} from './dto/booking-date-blocks.dto';
import { lockBookingDateBlocks } from './booking-date-blocks.constants';

const MAX_BLOCK_DAYS = 365;
const BLOCKING_RESERVATION_STATUSES = [
  ReservationStatus.CONFIRMED,
  ReservationStatus.CHECKED_IN,
] as const;

const bookingDateBlockSelect = {
  id: true,
  startDate: true,
  endDate: true,
  reason: true,
  status: true,
  createdAt: true,
  deactivatedAt: true,
  updatedAt: true,
  createdBy: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
  deactivatedBy: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
} satisfies Prisma.BookingDateBlockSelect;

type BookingDateBlockRecord = Prisma.BookingDateBlockGetPayload<{
  select: typeof bookingDateBlockSelect;
}>;

@Injectable()
export class BookingDateBlocksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(
    query: ListBookingDateBlocksQueryDto,
  ): Promise<{ data: BookingDateBlockResponse[] }> {
    const from = query.from ? this.toDatabaseDate(query.from) : undefined;
    const to = query.to
      ? this.addDays(this.toDatabaseDate(query.to), 1)
      : undefined;
    const records = await this.prisma.bookingDateBlock.findMany({
      where: {
        status: query.status,
        startDate: to ? { lt: to } : undefined,
        endDate: from ? { gt: from } : undefined,
      },
      select: bookingDateBlockSelect,
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
      take: 500,
    });
    return { data: records.map((record) => this.toResponse(record)) };
  }

  async create(
    actor: AccessTokenPayload,
    dto: CreateBookingDateBlockDto,
    context: SessionContext,
  ): Promise<BookingDateBlockResponse> {
    const startDate = this.toDatabaseDate(dto.startDate);
    const endDate = this.toDatabaseDate(dto.endDate);
    this.validateRange(startDate, endDate);
    const reason = dto.reason?.trim() || null;

    return this.prisma.$transaction(async (transaction) => {
      await lockBookingDateBlocks(transaction);
      const overlap = await transaction.bookingDateBlock.findFirst({
        where: {
          status: BookingDateBlockStatus.ACTIVE,
          startDate: { lt: endDate },
          endDate: { gt: startDate },
        },
        select: { id: true, startDate: true, endDate: true },
      });
      if (overlap) {
        throw new ConflictException(
          `The selected dates overlap an active booking block (${this.toDateString(overlap.startDate)} to ${this.toDateString(overlap.endDate)})`,
        );
      }

      const bookingConflicts = await this.findBookingConflicts(
        transaction,
        startDate,
        endDate,
      );
      if (bookingConflicts.length > 0) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'BOOKING_DATE_BLOCK_BOOKING_CONFLICT',
          message:
            'The selected dates cannot be blocked because they overlap existing bookings.',
          conflicts: bookingConflicts,
        });
      }

      const record = await transaction.bookingDateBlock.create({
        data: {
          startDate,
          endDate,
          reason,
          createdByUserId: actor.sub,
        },
        select: bookingDateBlockSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'BOOKING_DATE_BLOCK_CREATED',
          targetType: 'BOOKING_DATE_BLOCK',
          targetId: record.id,
          details: {
            startDate: this.toDateString(record.startDate),
            endDate: this.toDateString(record.endDate),
            reason: record.reason,
            status: record.status,
          },
          context,
        },
        transaction,
      );
      return this.toResponse(record);
    });
  }

  async deactivate(
    actor: AccessTokenPayload,
    id: string,
    context: SessionContext,
  ): Promise<BookingDateBlockResponse> {
    return this.prisma.$transaction(async (transaction) => {
      await lockBookingDateBlocks(transaction);
      const current = await transaction.bookingDateBlock.findUnique({
        where: { id },
        select: bookingDateBlockSelect,
      });
      if (!current) throw new NotFoundException('Booking date block not found');
      if (current.status === BookingDateBlockStatus.INACTIVE)
        return this.toResponse(current);

      const record = await transaction.bookingDateBlock.update({
        where: { id },
        data: {
          status: BookingDateBlockStatus.INACTIVE,
          deactivatedByUserId: actor.sub,
          deactivatedAt: new Date(),
        },
        select: bookingDateBlockSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'BOOKING_DATE_BLOCK_DEACTIVATED',
          targetType: 'BOOKING_DATE_BLOCK',
          targetId: record.id,
          details: {
            startDate: this.toDateString(record.startDate),
            endDate: this.toDateString(record.endDate),
            reason: record.reason,
            beforeStatus: current.status,
            afterStatus: record.status,
          },
          context,
        },
        transaction,
      );
      return this.toResponse(record);
    });
  }

  private validateRange(startDate: Date, endDate: Date): void {
    const today = this.manilaToday();
    if (startDate < today)
      throw new BadRequestException('Booking blocks cannot start in the past');
    const rangeDays = Math.round(
      (endDate.getTime() - startDate.getTime()) / 86_400_000,
    );
    if (rangeDays <= 0)
      throw new BadRequestException('End date must be after start date');
    if (rangeDays > MAX_BLOCK_DAYS)
      throw new BadRequestException(
        `A booking block cannot exceed ${MAX_BLOCK_DAYS} days`,
      );
  }

  private async findBookingConflicts(
    transaction: Prisma.TransactionClient,
    startDate: Date,
    endDate: Date,
  ): Promise<BookingDateBlockConflict[]> {
    const now = new Date();
    const [reservations, checkoutHolds, bookingChangeAssignments] =
      await Promise.all([
        transaction.reservation.findMany({
          where: {
            status: { in: [...BLOCKING_RESERVATION_STATUSES] },
            startDate: { lt: endDate },
            endDate: { gt: startDate },
          },
          select: {
            bookingReference: true,
            status: true,
            packageName: true,
            packageType: true,
            startDate: true,
            endDate: true,
            guestCount: true,
            contactFirstName: true,
            contactLastName: true,
            contactEmail: true,
          },
          orderBy: [{ startDate: 'asc' }, { bookingReference: 'asc' }],
        }),
        transaction.checkoutHold.findMany({
          where: {
            status: 'ACTIVE',
            expiresAt: { gt: now },
            startDate: { lt: endDate },
            endDate: { gt: startDate },
          },
          select: {
            reference: true,
            status: true,
            package: { select: { name: true } },
            packageType: true,
            startDate: true,
            endDate: true,
            guestCount: true,
            contactEmail: true,
            expiresAt: true,
          },
          orderBy: [{ startDate: 'asc' }, { reference: 'asc' }],
        }),
        transaction.reservationUnitAssignment.findMany({
          where: {
            blocksAvailability: true,
            startDate: { lt: endDate },
            endDate: { gt: startDate },
            bookingChange: {
              status: 'AWAITING_PAYMENT',
              paymentDueAt: { gt: now },
            },
          },
          select: {
            startDate: true,
            endDate: true,
            bookingChange: {
              select: {
                id: true,
                status: true,
                paymentDueAt: true,
                reservation: {
                  select: {
                    bookingReference: true,
                    packageName: true,
                    packageType: true,
                    guestCount: true,
                    contactFirstName: true,
                    contactLastName: true,
                    contactEmail: true,
                  },
                },
              },
            },
          },
          orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
        }),
      ]);

    const bookingChangeConflicts = new Map<string, BookingDateBlockConflict>();
    for (const assignment of bookingChangeAssignments) {
      const change = assignment.bookingChange;
      if (!change || bookingChangeConflicts.has(change.id)) continue;
      const reservation = change.reservation;
      bookingChangeConflicts.set(change.id, {
        kind: 'BOOKING_CHANGE_HOLD',
        reference: reservation.bookingReference,
        status: change.status,
        packageName: reservation.packageName,
        packageType: reservation.packageType,
        startDate: this.toDateString(assignment.startDate),
        endDate: this.toDateString(assignment.endDate),
        guestCount: reservation.guestCount,
        contactName:
          `${reservation.contactFirstName} ${reservation.contactLastName}`.trim() ||
          null,
        contactEmail: reservation.contactEmail,
        expiresAt: change.paymentDueAt?.toISOString() ?? null,
      });
    }

    return [
      ...reservations.map((reservation) => ({
        kind: 'RESERVATION' as const,
        reference: reservation.bookingReference,
        status: reservation.status,
        packageName: reservation.packageName,
        packageType: reservation.packageType,
        startDate: this.toDateString(reservation.startDate),
        endDate: this.toDateString(reservation.endDate),
        guestCount: reservation.guestCount,
        contactName:
          `${reservation.contactFirstName} ${reservation.contactLastName}`.trim() ||
          null,
        contactEmail: reservation.contactEmail,
        expiresAt: null,
      })),
      ...checkoutHolds.map((hold) => ({
        kind: 'CHECKOUT_HOLD' as const,
        reference: hold.reference,
        status: hold.status,
        packageName: hold.package.name,
        packageType: hold.packageType,
        startDate: this.toDateString(hold.startDate),
        endDate: this.toDateString(hold.endDate),
        guestCount: hold.guestCount,
        contactName: null,
        contactEmail: hold.contactEmail || null,
        expiresAt: hold.expiresAt.toISOString(),
      })),
      ...bookingChangeConflicts.values(),
    ].sort(
      (left, right) =>
        left.startDate.localeCompare(right.startDate) ||
        left.reference.localeCompare(right.reference),
    );
  }

  private toResponse(record: BookingDateBlockRecord): BookingDateBlockResponse {
    return {
      id: record.id,
      startDate: this.toDateString(record.startDate),
      endDate: this.toDateString(record.endDate),
      reason: record.reason,
      status: record.status,
      createdBy: this.person(record.createdBy),
      deactivatedBy: record.deactivatedBy
        ? this.person(record.deactivatedBy)
        : null,
      createdAt: record.createdAt.toISOString(),
      deactivatedAt: record.deactivatedAt?.toISOString() ?? null,
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private person(person: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  }) {
    return {
      id: person.id,
      name: `${person.firstName} ${person.lastName}`.trim() || person.email,
    };
  }

  private manilaToday(): Date {
    const date = new Date(Date.now() + 8 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    return this.toDatabaseDate(date);
  }

  private toDatabaseDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
  }

  private addDays(value: Date, days: number): Date {
    const result = new Date(value);
    result.setUTCDate(result.getUTCDate() + days);
    return result;
  }

  private toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}
