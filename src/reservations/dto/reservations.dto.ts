import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const id = z.uuid();
const date = z.iso.date();
const reservationStatus = z.enum([
  'PENDING',
  'CONFIRMED',
  'REJECTED',
  'CANCELLED',
]);
const packageType = z.enum(['DAY_TOUR', 'OVERNIGHT']);
const pricingMode = z.enum(['PER_PERSON', 'FIXED']);
const bookingReference = z
  .string()
  .trim()
  .min(8)
  .max(24)
  .transform((value) => value.toUpperCase());
const email = z
  .email()
  .max(320)
  .transform((value) => value.trim().toLowerCase());
const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional();
const money = z.string().regex(/^\d{1,10}\.\d{2}$/);

const publicReservationResponse = z.object({
  bookingReference,
  status: reservationStatus,
  package: z.object({
    id,
    name: z.string(),
    type: packageType,
    pricingMode,
    basePrice: money.nullable(),
    entrancePricePerGuest: money.nullable(),
    includedGuests: z.number().int().positive().nullable(),
    inclusions: z.array(z.string()),
    accommodationRequirements: z.array(
      z.object({
        accommodationTypeId: id,
        accommodationTypeName: z.string(),
        maxGuestsPerUnit: z.number().int().positive(),
        quantity: z.number().int().positive(),
      }),
    ),
  }),
  stay: z.object({
    startDate: date,
    endDate: date,
    guestCount: z.number().int().positive(),
  }),
  contact: z.object({
    firstName: z.string(),
    lastName: z.string(),
    email,
    phone: z.string(),
  }),
  specialRequests: z.string().nullable(),
  pricing: z.object({
    chargedEntranceGuestCount: z.number().int().nonnegative(),
    packageSubtotal: money,
    entranceSubtotal: money,
    totalAmount: money,
  }),
  createdAt: z.iso.datetime(),
});

export class CreatePublicReservationDto extends createZodDto(
  z
    .object({
      packageId: id,
      startDate: date,
      endDate: date.optional(),
      guestCount: z.number().int().min(1).max(1000),
      firstName: z.string().trim().min(1).max(100),
      lastName: z.string().trim().min(1).max(100),
      email,
      phone: z.string().trim().min(7).max(30),
      specialRequests: nullableText(2000),
    })
    .refine(({ startDate, endDate }) => !endDate || endDate > startDate, {
      path: ['endDate'],
      message: 'End date must be after start date',
    }),
) {}

export class LookupPublicReservationDto extends createZodDto(
  z.object({ bookingReference, email }),
) {}

export class PublicReservationResponseDto extends createZodDto(
  publicReservationResponse,
) {}
