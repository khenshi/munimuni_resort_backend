import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { paymentSummarySchema } from '../../payments/dto/payments.dto';

const id = z.uuid();
const date = z.iso.date();
const money = z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/);
const packageType = z.enum(['DAY_TOUR', 'OVERNIGHT']);
const pricingMode = z.enum(['PER_PERSON', 'FIXED']);
const paymentOption = z.enum(['FULL', 'DOWNPAYMENT']);

export const unifiedBookingSource = z.enum([
  'RESERVATION',
  'BOOKING_PAYMENT_REQUEST',
]);
export const unifiedBookingStatus = z.enum([
  'PENDING',
  'NEEDS_RECONCILIATION',
  'REJECTED',
  'CONFIRMED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
]);
const requestStatus = z.enum([
  'PENDING_REVIEW',
  'REQUIRES_RECONCILIATION',
  'REJECTED',
]);
const reservationStatus = z.enum([
  'CONFIRMED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
]);
const verificationState = z.enum([
  'VERIFIED',
  'PENDING_REVIEW',
  'NEEDS_RECONCILIATION',
  'REJECTED',
]);

const unit = z.object({
  id,
  code: z.string(),
  name: z.string(),
  accommodationTypeId: id,
});

const unifiedBookingItem = z.object({
  key: z.string().min(1),
  source: unifiedBookingSource,
  id,
  reservationId: id.nullable(),
  bookingPaymentRequestId: id.nullable(),
  reference: z.string(),
  status: unifiedBookingStatus,
  reservationStatus: reservationStatus.nullable(),
  requestStatus: requestStatus.nullable(),
  verificationState,
  paymentOption,
  requiredInitialAmount: money,
  submittedAmount: money.nullable(),
  paymentSummary: paymentSummarySchema.nullable(),
  balanceDue: money.nullable(),
  inventoryHeld: z.boolean(),
  units: z.array(unit),
  package: z.object({
    id,
    name: z.string(),
    type: packageType,
    pricingMode,
  }),
  stay: z.object({
    startDate: date,
    endDate: date,
    guestCount: z.number().int().positive(),
  }),
  contact: z.object({
    firstName: z.string(),
    lastName: z.string(),
    email: z.email().nullable(),
    phone: z.string(),
  }),
  createdAt: z.iso.datetime(),
  submittedAt: z.iso.datetime().nullable(),
});

export class ListUnifiedBookingsQueryDto extends createZodDto(
  z
    .object({
      search: z.string().trim().min(1).max(150).optional(),
      source: z
        .enum(['ALL', 'RESERVATION', 'BOOKING_PAYMENT_REQUEST'])
        .default('ALL'),
      status: unifiedBookingStatus.optional(),
      type: packageType.optional(),
      from: date.optional(),
      to: date.optional(),
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    })
    .refine(({ from, to }) => !from || !to || from <= to, {
      path: ['to'],
      message: '`to` must be after or equal to `from`',
    }),
) {}

export class UnifiedBookingItemDto extends createZodDto(unifiedBookingItem) {}

export class UnifiedBookingListResponseDto extends createZodDto(
  z.object({
    data: z.array(unifiedBookingItem),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}
