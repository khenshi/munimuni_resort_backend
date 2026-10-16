import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CreatePublicReservationDto } from '../../reservations/dto/reservations.dto';
import { stayScheduleSchema } from '../../reservations/stay-schedule';
import { bookingPaymentPublicSnapshotSchema } from '../../reservations/booking-payment-snapshot';

const holdReference = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^HOLD-[A-F0-9]{16}$/));
const positiveMoney = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/)
  .refine((value) => value !== '0.00', {
    message: 'Amount must be greater than zero',
  });

export class StartCheckoutHoldDto extends createZodDto(
  CreatePublicReservationDto.schema
    .safeExtend({
      paymentOption: z.enum(['FULL', 'DOWNPAYMENT']).optional(),
      idempotencyKey: z.uuid(),
    })
    .strict(),
) {}

export class CheckoutHoldReferenceDto extends createZodDto(
  z.object({ reference: holdReference }),
) {}

export class CheckoutHoldResponseDto extends createZodDto(
  z.object({
    reference: holdReference,
    status: z.enum(['ACTIVE', 'EXPIRED', 'CONVERTED']),
    expiresAt: z.iso.datetime(),
    totalAmount: positiveMoney,
    paymentOption: z.enum(['FULL', 'DOWNPAYMENT']),
    downpaymentPercentage: z.number().int().min(1).max(99),
    requiredInitialAmount: positiveMoney,
    inventoryHeld: z.boolean(),
    booking: bookingPaymentPublicSnapshotSchema.extend({
      schedule: stayScheduleSchema,
    }),
  }),
) {}
