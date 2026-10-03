import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { guestPhoneInputSchema } from '../guest-normalization';

const id = z.uuid();
const emailInput = z
  .email()
  .max(320)
  .transform((value) => value.trim().toLowerCase());
const nullableAddress = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim().length === 0 ? null : value,
  z.string().trim().max(500).nullable().optional(),
);
const reservationStatus = z.enum([
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
]);
const pagination = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
const guestProfileSummarySchema = z.object({
  id,
  firstName: z.string(),
  lastName: z.string(),
  email: z.email().nullable(),
  phone: z.string(),
  address: z.string().nullable(),
  reservationCount: z.number().int().nonnegative(),
  lastReservationAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export class GuestIdParamsDto extends createZodDto(z.object({ id })) {}

export class ListGuestsQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().min(1).max(200).optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class UpdateGuestProfileDto extends createZodDto(
  z
    .object({
      firstName: z.string().trim().min(1).max(100).optional(),
      lastName: z.string().trim().min(1).max(100).optional(),
      email: emailInput.nullable().optional(),
      phone: guestPhoneInputSchema.optional(),
      address: nullableAddress,
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      { message: 'At least one field must be provided' },
    ),
) {}

export class GuestProfileResponseDto extends createZodDto(
  guestProfileSummarySchema,
) {}

export class GuestProfileListResponseDto extends createZodDto(
  z.object({ data: z.array(guestProfileSummarySchema), pagination }),
) {}

export class GuestProfileDetailResponseDto extends createZodDto(
  guestProfileSummarySchema.extend({
    reservations: z.array(
      z.object({
        id,
        bookingReference: z.string(),
        packageName: z.string(),
        startDate: z.iso.date(),
        endDate: z.iso.date(),
        guestCount: z.number().int().positive(),
        status: reservationStatus,
        bookingType: z.enum(['ADVANCE_RESERVATION', 'WALK_IN']),
        totalAmount: z.string().regex(/^\d{1,10}\.\d{2}$/),
        createdAt: z.iso.datetime(),
      }),
    ),
  }),
) {}
