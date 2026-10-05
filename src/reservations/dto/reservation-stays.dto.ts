import { HttpErrorResponseDto } from '../../common/http/error-response.dto';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { stayScheduleSchema } from '../stay-schedule';
import { paymentSummarySchema } from '../../payments/dto/payments.dto';

export const stayBlockerSchema = z.enum([
  'BOOKING_REQUEST_PENDING',
  'AWAITING_CONTACT',
  'WRONG_STATUS',
  'OUTSIDE_BOOKED_DATES',
  'BEFORE_CHECK_IN_TIME',
  'CHECK_IN_WINDOW_ENDED',
  'INCOMPLETE_OCCUPANTS',
  'PAYMENT_DUE',
  'REFUND_PAYOUT_DUE',
  'INVALID_ASSIGNMENTS',
  'UNIT_OCCUPIED',
  'UNIT_NOT_CLEAN',
  'RENTAL_ITEMS_OUTSTANDING',
  'RENTAL_PAYMENT_DUE',
]);
export type StayBlocker = z.infer<typeof stayBlockerSchema>;
export class StayReadinessResponseDto extends createZodDto(
  z.object({
    reservationId: z.uuid(),
    status: z.enum([
      'PENDING',
      'CONFIRMED',
      'CHECKED_IN',
      'CHECKED_OUT',
      'REJECTED',
      'CANCELLED',
      'EXPIRED',
    ]),
    evaluatedAt: z.iso.datetime(),
    schedule: stayScheduleSchema,
    overdue: z.boolean(),
    occupantRegistration: z.object({
      expectedCount: z.number().int().positive(),
      registeredCount: z.number().int().nonnegative(),
      complete: z.boolean(),
    }),
    paymentSummary: paymentSummarySchema,
    checkIn: z.object({
      eligible: z.boolean(),
      blockers: z.array(stayBlockerSchema),
    }),
    checkOut: z.object({
      eligible: z.boolean(),
      blockers: z.array(stayBlockerSchema),
    }),
  }),
) {}

export class StayActionDto extends createZodDto(
  z.object({}).strict().default({}),
) {}

export class StayConflictResponseDto extends createZodDto(
  HttpErrorResponseDto.schema.extend({ blockers: z.array(stayBlockerSchema) }),
) {}
