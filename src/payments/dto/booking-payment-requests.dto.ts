import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CreatePublicReservationDto } from '../../reservations/dto/reservations.dto';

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
    .strict(),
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
