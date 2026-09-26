import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CreatePublicReservationDto } from '../../reservations/dto/reservations.dto';
import { stayScheduleSchema } from '../../reservations/stay-schedule';
import { bookingPaymentPublicSnapshotSchema } from '../../reservations/booking-payment-snapshot';

const positiveMoney = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/)
  .refine((value) => value !== '0.00', {
    message: 'Amount must be greater than zero',
  });

// Multipart text fields only. The controller must require and validate exactly
// one private proof file before accepting this request or acquiring inventory.
export class SubmitBookingPaymentRequestDto extends createZodDto(
  CreatePublicReservationDto.schema
    .safeExtend({
      guestCount: z.coerce.number<number>().int().min(1).max(1000),
      quotedTotalAmount: positiveMoney,
      paymentOption: z.enum(['FULL', 'DOWNPAYMENT']).optional(),
      amount: positiveMoney,
      method: z.enum(['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD', 'OTHER']),
      externalReference: z
        .string()
        .trim()
        .max(150)
        .transform((value) => value || null)
        .nullable()
        .optional(),
      idempotencyKey: z.uuid(),
    })
    .strict()
    .refine(
      ({ method, externalReference }) =>
        method === 'CASH' || Boolean(externalReference),
      {
        path: ['externalReference'],
        message: 'Online payments require a reference',
      },
    ),
) {}

export class LookupBookingPaymentRequestDto extends createZodDto(
  z.object({
    reference: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .pipe(z.string().regex(/^PAYREQ-[A-F0-9]{16}$/)),
    email: z
      .email()
      .max(320)
      .transform((value) => value.trim().toLowerCase()),
  }),
) {}

export class BookingPaymentRequestResponseDto extends createZodDto(
  z.object({
    reference: z.string().regex(/^PAYREQ-[A-F0-9]{16}$/),
    status: z.enum([
      'PENDING_REVIEW',
      'APPROVED',
      'REJECTED',
      'REQUIRES_RECONCILIATION',
    ]),
    conflict: z
      .enum(['PRICE_CHANGED', 'INVENTORY_UNAVAILABLE', 'AMOUNT_MISMATCH'])
      .nullable(),
    inventoryHeld: z.boolean(),
    quotedTotalAmount: positiveMoney,
    totalAmount: positiveMoney,
    paymentOption: z.enum(['FULL', 'DOWNPAYMENT']),
    downpaymentPercentage: z.number().int().min(1).max(99),
    requiredInitialAmount: positiveMoney,
    amount: positiveMoney,
    method: z.enum(['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD', 'OTHER']),
    booking: bookingPaymentPublicSnapshotSchema.extend({
      schedule: stayScheduleSchema,
    }),
    submittedAt: z.iso.datetime(),
    reviewedAt: z.iso.datetime().nullable(),
    rejectionReason: z.string().nullable(),
    bookingReference: z.string().nullable(),
    proof: z.object({ url: z.url(), expiresAt: z.iso.datetime() }),
  }),
) {}

export class BookingPaymentRequestIdParamsDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}

export class ListBookingPaymentRequestsQueryDto extends createZodDto(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z
      .enum([
        'PENDING_REVIEW',
        'REQUIRES_RECONCILIATION',
        'APPROVED',
        'REJECTED',
      ])
      .default('PENDING_REVIEW'),
  }),
) {}

export class RejectBookingPaymentRequestDto extends createZodDto(
  z.object({ reason: z.string().trim().min(1).max(500) }).strict(),
) {}

const staffRequest = BookingPaymentRequestResponseDto.schema.extend({
  id: z.uuid(),
  externalReference: z.string().nullable(),
  reservationId: z.uuid().nullable(),
  paymentId: z.uuid().nullable(),
  reviewedBy: z
    .object({
      id: z.uuid(),
      firstName: z.string(),
      lastName: z.string(),
      email: z.email(),
    })
    .nullable(),
  heldUnits: z.array(
    z.object({ id: z.uuid(), code: z.string(), accommodationTypeId: z.uuid() }),
  ),
});

export class StaffBookingPaymentRequestResponseDto extends createZodDto(
  staffRequest,
) {}

export class StaffBookingPaymentRequestListResponseDto extends createZodDto(
  z.object({
    data: z.array(staffRequest),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}
