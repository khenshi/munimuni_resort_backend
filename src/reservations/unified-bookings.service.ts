import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  calculatePaymentSummary,
  paymentSummaryPaymentsSelect,
  toPaymentSummaryResponse,
} from '../payments/payment-summary';
import { bookingPaymentSnapshotSchema } from './booking-payment-snapshot';
import {
  ListUnifiedBookingsQueryDto,
  UnifiedBookingListResponseDto,
} from './dto/unified-bookings.dto';

const reservationSelect = {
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
  paymentOption: true,
  requiredDepositAmount: true,
  totalAmount: true,
  payments: { select: paymentSummaryPaymentsSelect },
  accommodationRequirements: {
    select: {
      unitAssignments: {
        where: { blocksAvailability: true },
        select: {
          accommodationUnit: {
            select: {
              id: true,
              code: true,
              name: true,
              accommodationTypeId: true,
            },
          },
        },
      },
    },
  },
  createdAt: true,
} satisfies Prisma.ReservationSelect;

const requestSelect = {
  id: true,
  reference: true,
  status: true,
  packageId: true,
  packageType: true,
  startDate: true,
  endDate: true,
  guestCount: true,
  contactEmail: true,
  bookingSnapshot: true,
  totalAmount: true,
  paymentOption: true,
  requiredInitialAmount: true,
  amount: true,
  submittedAt: true,
  reservationId: true,
  unitHolds: {
    where: { blocksAvailability: true },
    select: {
      accommodationUnit: {
        select: {
          id: true,
          code: true,
          name: true,
          accommodationTypeId: true,
        },
      },
    },
  },
} satisfies Prisma.BookingPaymentRequestSelect;

type ReservationRecord = Prisma.ReservationGetPayload<{
  select: typeof reservationSelect;
}>;
type RequestRecord = Prisma.BookingPaymentRequestGetPayload<{
  select: typeof requestSelect;
}>;

const reservationStatuses = [
  'CONFIRMED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
] as const;
const requestStatuses = [
  'PENDING_REVIEW',
  'REQUIRES_RECONCILIATION',
  'REJECTED',
] as const;

type UnifiedBookingItem = {
  key: string;
  source: 'RESERVATION' | 'BOOKING_PAYMENT_REQUEST';
  id: string;
  reservationId: string | null;
  bookingPaymentRequestId: string | null;
  reference: string;
  status:
    | 'PENDING'
    | 'NEEDS_RECONCILIATION'
    | 'REJECTED'
    | 'CONFIRMED'
    | 'CHECKED_IN'
    | 'CHECKED_OUT'
    | 'CANCELLED';
  reservationStatus:
    'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED' | null;
  requestStatus:
    'PENDING_REVIEW' | 'REQUIRES_RECONCILIATION' | 'REJECTED' | null;
  verificationState:
    'VERIFIED' | 'PENDING_REVIEW' | 'NEEDS_RECONCILIATION' | 'REJECTED';
  paymentOption: 'FULL' | 'DOWNPAYMENT';
  requiredInitialAmount: string;
  submittedAmount: string | null;
  paymentSummary: ReturnType<typeof toPaymentSummaryResponse> | null;
  balanceDue: string | null;
  inventoryHeld: boolean;
  units: Array<{
    id: string;
    code: string;
    name: string;
    accommodationTypeId: string;
  }>;
  package: {
    id: string;
    name: string;
    type: 'DAY_TOUR' | 'OVERNIGHT';
    pricingMode: 'PER_PERSON' | 'FIXED';
  };
  stay: { startDate: string; endDate: string; guestCount: number };
  contact: {
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string;
  };
  createdAt: string;
  submittedAt: string | null;
};

@Injectable()
export class UnifiedBookingsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    query: ListUnifiedBookingsQueryDto,
  ): Promise<UnifiedBookingListResponseDto> {
    const wantsReservations =
      query.source !== 'BOOKING_PAYMENT_REQUEST' &&
      (!query.status ||
        (reservationStatuses as readonly string[]).includes(query.status));
    const wantsRequests =
      query.source !== 'RESERVATION' &&
      (!query.status || this.requestStatusFor(query.status) !== null);
    const offset = (query.page - 1) * query.limit;
    const take = offset + query.limit;
    const reservationWhere = wantsReservations
      ? this.reservationWhere(query)
      : undefined;
    const requestWhere = wantsRequests ? this.requestWhere(query) : undefined;

    const [reservations, reservationTotal, requests, requestTotal] =
      await this.prisma.$transaction(async (transaction) =>
        Promise.all([
          wantsReservations
            ? transaction.reservation.findMany({
                where: reservationWhere,
                select: reservationSelect,
                orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
                take,
              })
            : Promise.resolve([] as ReservationRecord[]),
          wantsReservations
            ? transaction.reservation.count({ where: reservationWhere })
            : Promise.resolve(0),
          wantsRequests
            ? transaction.bookingPaymentRequest.findMany({
                where: requestWhere,
                select: requestSelect,
                orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }],
                take,
              })
            : Promise.resolve([] as RequestRecord[]),
          wantsRequests
            ? transaction.bookingPaymentRequest.count({ where: requestWhere })
            : Promise.resolve(0),
        ]),
      );

    const data = [
      ...reservations.map((record) => this.reservationItem(record)),
      ...requests.map((record) => this.requestItem(record)),
    ]
      .sort((left, right) => {
        const created = right.createdAt.localeCompare(left.createdAt);
        return created || left.key.localeCompare(right.key);
      })
      .slice(offset, offset + query.limit);

    const total = reservationTotal + requestTotal;
    return {
      data,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  private reservationWhere(
    query: ListUnifiedBookingsQueryDto,
  ): Prisma.ReservationWhereInput {
    const status = query.status;
    return {
      status:
        status && (reservationStatuses as readonly string[]).includes(status)
          ? (status as (typeof reservationStatuses)[number])
          : { in: [...reservationStatuses] },
      packageType: query.type,
      startDate: this.dateRange(query.from, query.to),
      OR: query.search
        ? [
            {
              bookingReference: { contains: query.search, mode: 'insensitive' },
            },
            { packageName: { contains: query.search, mode: 'insensitive' } },
            {
              contactFirstName: { contains: query.search, mode: 'insensitive' },
            },
            {
              contactLastName: { contains: query.search, mode: 'insensitive' },
            },
            { contactEmail: { contains: query.search, mode: 'insensitive' } },
            { contactPhone: { contains: query.search } },
          ]
        : undefined,
    };
  }

  private requestWhere(
    query: ListUnifiedBookingsQueryDto,
  ): Prisma.BookingPaymentRequestWhereInput {
    const status = query.status ? this.requestStatusFor(query.status) : null;
    return {
      reservationId: null,
      status: status ? status : { in: [...requestStatuses] },
      packageType: query.type,
      startDate: this.dateRange(query.from, query.to),
      OR: query.search
        ? [
            { reference: { contains: query.search, mode: 'insensitive' } },
            { contactEmail: { contains: query.search, mode: 'insensitive' } },
            {
              externalReference: {
                contains: query.search,
                mode: 'insensitive',
              },
            },
            {
              bookingSnapshot: {
                path: ['package', 'name'],
                string_contains: query.search,
                mode: 'insensitive',
              },
            },
            {
              bookingSnapshot: {
                path: ['contact', 'firstName'],
                string_contains: query.search,
                mode: 'insensitive',
              },
            },
            {
              bookingSnapshot: {
                path: ['contact', 'lastName'],
                string_contains: query.search,
                mode: 'insensitive',
              },
            },
          ]
        : undefined,
    };
  }

  private requestStatusFor(
    status: NonNullable<ListUnifiedBookingsQueryDto['status']>,
  ): (typeof requestStatuses)[number] | null {
    if (status === 'PENDING') return 'PENDING_REVIEW';
    if (status === 'NEEDS_RECONCILIATION') return 'REQUIRES_RECONCILIATION';
    if (status === 'REJECTED') return 'REJECTED';
    return null;
  }

  private dateRange(from?: string, to?: string) {
    return from || to
      ? {
          gte: from ? new Date(`${from}T00:00:00.000Z`) : undefined,
          lte: to ? new Date(`${to}T00:00:00.000Z`) : undefined,
        }
      : undefined;
  }

  private reservationItem(record: ReservationRecord): UnifiedBookingItem {
    const paymentSummary = calculatePaymentSummary(record);
    return {
      key: `reservation:${record.id}`,
      source: 'RESERVATION',
      id: record.id,
      reservationId: record.id,
      bookingPaymentRequestId: null,
      reference: record.bookingReference,
      status: record.status,
      reservationStatus: record.status,
      requestStatus: null,
      verificationState: 'VERIFIED',
      paymentOption: record.paymentOption,
      requiredInitialAmount: record.requiredDepositAmount.toFixed(2),
      submittedAmount: null,
      paymentSummary: toPaymentSummaryResponse(paymentSummary),
      balanceDue: paymentSummary.balanceDue.toFixed(2),
      inventoryHeld: record.status !== 'CANCELLED',
      units: record.accommodationRequirements.flatMap((requirement) =>
        requirement.unitAssignments.map(
          ({ accommodationUnit }) => accommodationUnit,
        ),
      ),
      package: {
        id: record.packageId,
        name: record.packageName,
        type: record.packageType,
        pricingMode: record.pricingMode,
      },
      stay: {
        startDate: this.dateString(record.startDate),
        endDate: this.dateString(record.endDate),
        guestCount: record.guestCount,
      },
      contact: {
        firstName: record.contactFirstName,
        lastName: record.contactLastName,
        email: record.contactEmail,
        phone: record.contactPhone,
      },
      createdAt: record.createdAt.toISOString(),
      submittedAt: null,
    };
  }

  private requestItem(record: RequestRecord): UnifiedBookingItem {
    const snapshot = bookingPaymentSnapshotSchema.parse(record.bookingSnapshot);
    const status =
      record.status === 'PENDING_REVIEW'
        ? 'PENDING'
        : record.status === 'REQUIRES_RECONCILIATION'
          ? 'NEEDS_RECONCILIATION'
          : 'REJECTED';
    const persistedRequestStatus = record.status as
      'PENDING_REVIEW' | 'REQUIRES_RECONCILIATION' | 'REJECTED';
    const units = record.unitHolds.map(
      ({ accommodationUnit }) => accommodationUnit,
    );
    return {
      key: `booking-payment-request:${record.id}`,
      source: 'BOOKING_PAYMENT_REQUEST',
      id: record.id,
      reservationId: null,
      bookingPaymentRequestId: record.id,
      reference: record.reference,
      status,
      reservationStatus: null,
      requestStatus: persistedRequestStatus,
      verificationState:
        record.status === 'PENDING_REVIEW'
          ? 'PENDING_REVIEW'
          : record.status === 'REQUIRES_RECONCILIATION'
            ? 'NEEDS_RECONCILIATION'
            : 'REJECTED',
      paymentOption: record.paymentOption,
      requiredInitialAmount: record.requiredInitialAmount.toFixed(2),
      submittedAmount: record.amount.toFixed(2),
      paymentSummary: null,
      balanceDue: null,
      inventoryHeld: record.status === 'PENDING_REVIEW' || units.length > 0,
      units,
      package: {
        id: snapshot.package.id,
        name: snapshot.package.name,
        type: snapshot.package.type,
        pricingMode: snapshot.package.pricingMode,
      },
      stay: snapshot.stay,
      contact: snapshot.contact,
      createdAt: record.submittedAt.toISOString(),
      submittedAt: record.submittedAt.toISOString(),
    };
  }

  private dateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }
}
