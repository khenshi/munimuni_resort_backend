import { receivingAccountSnapshotSchema } from '../../settings/dto/payment-accounts.dto';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { stayScheduleSchema } from '../../reservations/stay-schedule';
import { bookingPaymentPublicSnapshotSchema } from '../../reservations/booking-payment-snapshot';

const positiveMoney = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/)
  .refine((value) => value !== '0.00', {
    message: 'Amount must be greater than zero',
  });

const holdReference = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^HOLD-[A-F0-9]{16}$/));
// Multipart text fields only. The controller must require and validate exactly
// one private proof file before accepting this request.
export class SubmitBookingPaymentRequestDto extends createZodDto(
  z
    .object({
      holdReference,
      amount: positiveMoney,
      externalReference: z.string().trim().min(1).max(150),
      idempotencyKey: z.uuid(),
    })
    .strict(),
) {}

export class LookupBookingPaymentRequestDto extends createZodDto(
  z.object({
    reference: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .pipe(z.string().regex(/^PAYREQ-[A-F0-9]{16}$/)),
  }),
) {}

export class BookingPaymentRequestResponseDto extends createZodDto(
  z.object({
    reference: z.string().regex(/^PAYREQ-[A-F0-9]{16}$/),
    status: z.enum(['PENDING_REVIEW', 'APPROVED', 'REJECTED']),
    rejectionCode: z
      .enum([
        'PAYMENT_WINDOW_EXPIRED',
        'AMOUNT_MISMATCH',
        'INVENTORY_UNAVAILABLE',
        'PAYMENT_PROOF_INVALID',
        'PRICE_CHANGED',
      ])
      .nullable(),
    inventoryHeld: z.boolean(),
    quotedTotalAmount: positiveMoney,
    totalAmount: positiveMoney,
    paymentOption: z.enum(['FULL', 'DOWNPAYMENT']),
    downpaymentPercentage: z.number().int().min(1).max(99),
    requiredInitialAmount: positiveMoney,
    amount: positiveMoney,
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
      .enum(['PENDING_REVIEW', 'APPROVED', 'REJECTED'])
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
  receivingAccountId: z.uuid().nullable(),
  receivingAccountSnapshot: receivingAccountSnapshotSchema.nullable(),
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
