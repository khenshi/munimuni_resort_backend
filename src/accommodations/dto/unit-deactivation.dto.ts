import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const replacement = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
});
const impact = z.object({
  assignmentId: z.uuid(),
  kind: z.enum(['RESERVATION', 'PAYMENT_REQUEST']),
  reservationId: z.uuid().nullable(),
  bookingReference: z.string().nullable(),
  paymentRequestId: z.uuid().nullable(),
  paymentRequestReference: z.string().nullable(),
  status: z.string(),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  requiredCapacity: z.number().int().nonnegative(),
  suggestedReplacement: replacement.nullable(),
  blocker: z
    .enum(['CHECKED_IN', 'NO_COMPATIBLE_REPLACEMENT', 'INVALID_ASSIGNMENT'])
    .nullable(),
});

export class UnitDeactivationPreviewDto extends createZodDto(
  z.object({
    unit: replacement.extend({
      status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE']),
      accommodationTypeId: z.uuid(),
    }),
    previewToken: z.string().regex(/^[a-f0-9]{64}$/),
    hasCheckedInOccupant: z.boolean(),
    affectedReservations: z.array(impact),
    validPaymentRequestHolds: z.array(impact),
    unresolvedAssignmentIds: z.array(z.uuid()),
    catalogBlocker: z.string().nullable(),
    canDeactivate: z.boolean(),
  }),
) {}

export class ConfirmUnitDeactivationDto extends createZodDto(
  z
    .object({
      previewToken: z.string().regex(/^[a-f0-9]{64}$/),
      reason: z.string().trim().min(1).max(1000),
      replacements: z
        .array(
          z.object({ assignmentId: z.uuid(), replacementUnitId: z.uuid() }),
        )
        .max(500),
    })
    .strict()
    .refine(
      (value) =>
        new Set(value.replacements.map((row) => row.assignmentId)).size ===
        value.replacements.length,
      {
        message: 'Each assignment must occur only once',
        path: ['replacements'],
      },
    ),
) {}

export class UnitDeactivationResultDto extends createZodDto(
  z.object({
    unitId: z.uuid(),
    status: z.literal('INACTIVE'),
    replacements: z.array(
      z.object({
        assignmentId: z.uuid(),
        originalUnitId: z.uuid(),
        replacementUnitId: z.uuid(),
        bookingReference: z.string().nullable(),
        paymentRequestReference: z.string().nullable(),
      }),
    ),
  }),
) {}
