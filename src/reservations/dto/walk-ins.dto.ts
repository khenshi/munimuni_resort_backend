import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  paymentMethodSchema,
  usesPaymentAccount,
} from '../../common/payment-methods';
import { CreatePublicReservationDto } from './reservations.dto';

const positiveMoney = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/)
  .refine((value) => value !== '0.00', 'Amount must be greater than zero');
export class CreateWalkInDto extends createZodDto(
  z
    .object({
      ...CreatePublicReservationDto.schema.shape,
      guestCount: z.coerce.number<number>().int().min(1).max(1000),
      email: z.preprocess(
        (value) => (value === '' ? null : value),
        z
          .email()
          .max(320)
          .transform((value) => value.trim().toLowerCase())
          .nullable()
          .optional(),
      ),
      amount: positiveMoney,
      quotedTotalAmount: positiveMoney,
      method: paymentMethodSchema,
      paymentAccountId: z.uuid().optional(),
      externalReference: z
        .string()
        .trim()
        .min(1)
        .max(150)
        .nullable()
        .optional(),
      idempotencyKey: z.uuid(),
    })
    .strict()
    .refine(({ startDate, endDate }) => !endDate || endDate > startDate, {
      path: ['endDate'],
      message: 'End date must be after start date',
    })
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

export class WalkInEvidenceResponseDto extends createZodDto(
  z.object({
    evidence: z
      .object({ url: z.url(), expiresAt: z.iso.datetime() })
      .nullable(),
  }),
) {}
