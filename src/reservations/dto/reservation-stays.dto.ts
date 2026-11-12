import { HttpErrorResponseDto } from '../../common/http/error-response.dto';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { stayScheduleSchema } from '../stay-schedule';
import { paymentSummarySchema } from '../../payments/dto/payments.dto';

export const stayBlockerSchema = z.enum([
  'BOOKING_REQUEST_PENDING',
  'AWAITING_CONTACT',
  'BOOKING_PAYMENT_PENDING',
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
  'ROOM_MATERIAL_INSPECTION_REQUIRED',
]);
export type StayBlocker = z.infer<typeof stayBlockerSchema>;
export class StayReadinessResponseDto extends createZodDto(
  z.object({
    reservationId: z.uuid(),
    status: z.enum(['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED']),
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
      rooms: z.array(
        z.object({
          accommodationUnit: z.object({
            id: z.uuid(),
            code: z.string(),
            name: z.string(),
          }),
          materials: z.array(
            z.object({
              material: z.object({
                id: z.uuid(),
                sku: z.string(),
                name: z.string(),
                kind: z.enum(['CONSUMABLE', 'REUSABLE']),
                purpose: z.enum(['WORK_SUPPLY', 'LINEN']),
                unit: z.object({
                  id: z.uuid(),
                  code: z.string(),
                  symbol: z.string().nullable(),
                }),
              }),
              requiredQuantity: z.string(),
              currentQuantity: z.string(),
            }),
          ),
        }),
      ),
    }),
  }),
) {}

export class StayActionDto extends createZodDto(
  z
    .object({
      operationKey: z.uuid().optional(),
      inspection: z
        .array(
          z.object({
            accommodationUnitId: z.uuid(),
            lines: z.array(
              z.object({
                materialId: z.uuid(),
                usableQuantity: z.string().regex(/^\d{1,11}(\.\d{1,3})?$/),
                damagedQuantity: z.string().regex(/^\d{1,11}(\.\d{1,3})?$/),
                missingQuantity: z.string().regex(/^\d{1,11}(\.\d{1,3})?$/),
                note: z.string().trim().max(500).nullable().optional(),
              }),
            ),
          }),
        )
        .optional(),
    })
    .strict()
    .default({}),
) {}

export class StayConflictResponseDto extends createZodDto(
  HttpErrorResponseDto.schema.extend({ blockers: z.array(stayBlockerSchema) }),
) {}
