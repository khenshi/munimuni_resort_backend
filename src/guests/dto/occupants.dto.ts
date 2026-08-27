import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { guestPhoneInputSchema } from '../guest-normalization';

const id = z.uuid();
const date = z.iso.date();
const optionalEmail = z
  .email()
  .max(320)
  .transform((value) => value.trim().toLowerCase())
  .nullable()
  .optional();
const optionalPhone = guestPhoneInputSchema.nullable().optional();
const optionalDateOfBirth = date
  .refine((value) => value <= new Date().toISOString().slice(0, 10), {
    message: 'Date of birth cannot be in the future',
  })
  .nullable()
  .optional();
const bookingReferenceInput = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(
    z
      .string()
      .regex(/^MUNI-[A-F0-9]{16}$/, 'Use a valid MuniMuni booking reference'),
  );
const contactEmailInput = z
  .email()
  .max(320)
  .transform((value) => value.trim().toLowerCase());

export const occupantInputSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  category: z.enum(['ADULT', 'MINOR']),
  dateOfBirth: optionalDateOfBirth,
  email: optionalEmail,
  phone: optionalPhone,
});

const occupantResponseSchema = z.object({
  id,
  firstName: z.string(),
  lastName: z.string(),
  category: z.enum(['ADULT', 'MINOR']),
  dateOfBirth: date.nullable(),
  email: z.email().nullable(),
  phone: z.string().nullable(),
});

export const occupantRegistrationResponseSchema = z.object({
  bookingReference: z.string(),
  expectedCount: z.number().int().positive(),
  registeredCount: z.number().int().nonnegative(),
  complete: z.boolean(),
  occupants: z.array(occupantResponseSchema),
});

export class ReplaceReservationOccupantsDto extends createZodDto(
  z.object({ occupants: z.array(occupantInputSchema).max(1000) }),
) {}

export class LookupPublicOccupantsDto extends createZodDto(
  z.object({
    bookingReference: bookingReferenceInput,
    email: contactEmailInput,
  }),
) {}

export class ReplacePublicOccupantsDto extends createZodDto(
  z.object({
    bookingReference: bookingReferenceInput,
    email: contactEmailInput,
    occupants: z.array(occupantInputSchema).max(1000),
  }),
) {}

export class OccupantRegistrationResponseDto extends createZodDto(
  occupantRegistrationResponseSchema,
) {}
