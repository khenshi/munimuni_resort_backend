import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const id = z.uuid();
const date = z.iso.date();
const status = z.enum(['ACTIVE', 'INACTIVE']);

const dateRangeInput = z
  .object({
    startDate: date,
    endDate: date,
  })
  .refine(({ startDate, endDate }) => endDate > startDate, {
    path: ['endDate'],
    message: 'End date must be after start date',
  });

const actor = z.object({
  id,
  name: z.string(),
});

const bookingDateBlock = z.object({
  id,
  startDate: date,
  endDate: date,
  reason: z.string().nullable(),
  status,
  createdBy: actor,
  deactivatedBy: actor.nullable(),
  createdAt: z.iso.datetime(),
  deactivatedAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
});

export const bookingDateBlockConflict = z.object({
  kind: z.enum(['RESERVATION', 'CHECKOUT_HOLD', 'BOOKING_CHANGE_HOLD']),
  reference: z.string(),
  status: z.string(),
  packageName: z.string(),
  packageType: z.enum(['DAY_TOUR', 'OVERNIGHT']),
  startDate: date,
  endDate: date,
  guestCount: z.number().int().positive(),
  contactName: z.string().nullable(),
  contactEmail: z.string().nullable(),
  expiresAt: z.iso.datetime().nullable(),
});

export class BookingDateBlockParamsDto extends createZodDto(z.object({ id })) {}

export class CreateBookingDateBlockDto extends createZodDto(
  dateRangeInput.extend({
    reason: z.string().trim().max(500).optional(),
  }),
) {}

export class ListBookingDateBlocksQueryDto extends createZodDto(
  z
    .object({
      from: date.optional(),
      to: date.optional(),
      status: status.optional(),
    })
    .refine(({ from, to }) => !from || !to || to >= from, {
      path: ['to'],
      message: 'End filter date must be on or after the start filter date',
    }),
) {}

export class BookingDateBlockResponseDto extends createZodDto(
  bookingDateBlock,
) {}

export class BookingDateBlockListResponseDto extends createZodDto(
  z.object({ data: z.array(bookingDateBlock) }),
) {}

export type BookingDateBlockResponse = z.infer<typeof bookingDateBlock>;
export type BookingDateBlockConflict = z.infer<typeof bookingDateBlockConflict>;
