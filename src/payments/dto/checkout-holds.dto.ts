import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  CreatePublicReservationDto,
  StaffReservationResponseDto,
} from '../../reservations/dto/reservations.dto';
import { stayScheduleSchema } from '../../reservations/stay-schedule';
import { bookingPaymentPublicSnapshotSchema } from '../../reservations/booking-payment-snapshot';
import { PaymentMutationResponseDto } from './payments.dto';
import {
  paymentMethodSchema,
  usesPaymentAccount,
} from '../../common/payment-methods';

const holdReference = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^HOLD-[A-F0-9]{16}$/));
const staffHoldReference = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^STAFF-HOLD-[A-F0-9]{16}$/));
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

export class CancelCheckoutHoldDto extends createZodDto(
  z.object({ idempotencyKey: z.uuid() }).strict(),
) {}

export class CheckoutHoldReferenceDto extends createZodDto(
  z.object({ reference: holdReference }),
) {}

export class StaffCheckoutHoldReferenceDto extends createZodDto(
  z.object({ reference: staffHoldReference }),
) {}

const checkoutHoldResponse = (reference: z.ZodType<string>) =>
  z.object({
    reference,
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
  });

export class CheckoutHoldResponseDto extends createZodDto(
  checkoutHoldResponse(holdReference),
) {}

export class StaffCheckoutHoldResponseDto extends createZodDto(
  checkoutHoldResponse(staffHoldReference),
) {}

export class StaffCheckoutHoldCompletionDto extends createZodDto(
  z
    .object({
      amount: positiveMoney,
      method: paymentMethodSchema,
      paymentAccountId: z.uuid().optional(),
      externalReference: z.string().trim().min(1).max(150).optional(),
      idempotencyKey: z.uuid(),
    })
    .strict()
    .refine(
      ({ method, externalReference }) =>
        method === 'CASH' || Boolean(externalReference),
      {
        path: ['externalReference'],
        message: 'Online payments require a reference',
      },
    )
    .refine(
      ({ method, paymentAccountId }) =>
        usesPaymentAccount(method)
          ? Boolean(paymentAccountId)
          : !paymentAccountId,
      {
        path: ['paymentAccountId'],
        message:
          'Only bank transfers and e-wallets may specify a payment account, and both require one',
      },
    ),
) {}

export class StaffCheckoutHoldCompletionResponseDto extends createZodDto(
  z.object({
    reservation: StaffReservationResponseDto.schema,
    payment: PaymentMutationResponseDto.schema,
  }),
) {}
