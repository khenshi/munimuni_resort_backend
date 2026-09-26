import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const id = z.uuid();
const money = z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/);
const positiveMoney = money.refine((value) => value !== '0.00', {
  message: 'Amount must be greater than zero',
});

export class CreateAdditionalChargeDto extends createZodDto(
  z
    .object({
      bookingExtraId: id.optional(),
      name: z.string().trim().min(1).max(150),
      description: z.string().trim().max(1000).nullable().optional(),
      quantity: z.number().int().min(1).max(1000).default(1),
      unitPrice: positiveMoney,
      idempotencyKey: z.uuid().optional(),
    })
    .strict(),
) {}

export class DeclineAdditionalChargeDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(1).max(150),
      description: z.string().trim().max(1000).nullable().optional(),
      reason: z.string().trim().min(1).max(500),
    })
    .strict(),
) {}

export class ReservationAdditionalChargeParamsDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}

export class AdditionalChargeResponseDto extends createZodDto(
  z.object({
    id,
    reservationId: id,
    bookingExtraId: id.nullable(),
    name: z.string(),
    description: z.string().nullable(),
    quantity: z.number().int().positive(),
    unitPrice: money,
    subtotal: money,
    createdAt: z.iso.datetime(),
    recordedBy: z.object({
      id,
      firstName: z.string(),
      lastName: z.string(),
      email: z.email(),
    }),
  }),
) {}

export class AdditionalChargeListResponseDto extends createZodDto(
  z.object({ data: z.array(AdditionalChargeResponseDto.schema) }),
) {}
