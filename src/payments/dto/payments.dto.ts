import { receivingAccountSnapshotSchema } from '../../settings/dto/payment-accounts.dto';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  paymentMethodSchema,
  usesPaymentAccount,
} from '../../common/payment-methods';

const id = z.uuid();
const money = z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/);
const positiveMoney = money.refine((value) => value !== '0.00', {
  message: 'Amount must be greater than zero',
});
const paymentMethod = paymentMethodSchema;
const refundTiming = z.enum(['NOW', 'CHECK_IN_DAY']);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable()
    .optional();
const transactionTime = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())
  .refine(
    (value) => new Date(value).getTime() <= Date.now() + 5 * 60 * 1000,
    'Transaction time cannot be more than five minutes in the future',
  );
const staffSummary = z.object({
  id,
  firstName: z.string(),
  lastName: z.string(),
  email: z.email(),
});
const voidMetadata = z.object({
  voidedAt: z.iso.datetime().nullable(),
  voidReason: z.string().nullable(),
  voidedBy: staffSummary.nullable(),
});
const refundResponse = z
  .object({
    id,
    reference: z.string(),
    amount: money,
    purpose: z
      .enum([
        'RESERVATION_INITIAL',
        'RESERVATION_BALANCE',
        'RESERVATION_ADDITIONAL',
        'EQUIPMENT_RENTAL',
      ])
      .optional(),
    additionalChargeId: id.nullable().optional(),
    equipmentRentalId: id.nullable().optional(),
    method: paymentMethod,
    payoutAccountId: id.nullable(),
    payoutAccountSnapshot: receivingAccountSnapshotSchema.nullable(),
    externalReference: z.string().nullable(),
    reason: z.string(),
    settlementId: id.nullable().optional(),
    hasEvidence: z.boolean().optional(),
    refundedAt: z.iso.datetime(),
    recordedBy: staffSummary,
    createdAt: z.iso.datetime(),
  })
  .extend(voidMetadata.shape);
const paymentResponse = z
  .object({
    id,
    reference: z.string(),
    amount: money,
    method: paymentMethod,
    receivingAccountId: z.uuid().nullable(),
    receivingAccountSnapshot: receivingAccountSnapshotSchema.nullable(),
    externalReference: z.string().nullable(),
    note: z.string().nullable(),
    receivedAt: z.iso.datetime(),
    recordedBy: staffSummary,
    refunds: z.array(refundResponse),
    createdAt: z.iso.datetime(),
  })
  .extend(voidMetadata.shape);
export const paymentSummarySchema = z.object({
  paidAmount: money,
  refundedAmount: money,
  netPaidAmount: money,
  balanceDue: money,
  state: z.enum(['UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUNDED']),
});
const paymentMutationResponse = z.object({
  payment: paymentResponse,
  paymentSummary: paymentSummarySchema,
});

export class PaymentReservationIdParamsDto extends createZodDto(
  z.object({ id }),
) {}

export class RecordPaymentDto extends createZodDto(
  z
    .object({
      amount: positiveMoney,
      method: paymentMethod,
      purpose: z
        .enum([
          'RESERVATION_INITIAL',
          'RESERVATION_BALANCE',
          'RESERVATION_ADDITIONAL',
          'EQUIPMENT_RENTAL',
        ])
        .optional(),
      additionalChargeId: id.optional(),
      paymentAccountId: id.optional(),
      externalReference: optionalText(150),
      note: optionalText(500),
      receivedAt: transactionTime,
      idempotencyKey: z.uuid().optional(),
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

export class RecordBookingChangePaymentDto extends createZodDto(
  z
    .object({
      amount: positiveMoney,
      method: paymentMethod,
      paymentAccountId: id.optional(),
      externalReference: optionalText(150),
      note: optionalText(500),
      receivedAt: transactionTime,
      idempotencyKey: z.uuid().optional(),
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

export class FinancialRecordIdParamsDto extends createZodDto(
  z.object({ id }),
) {}

export class VoidFinancialRecordDto extends createZodDto(
  z.object({ reason: z.string().trim().min(1).max(500) }),
) {}

export class RecordRefundDto extends createZodDto(
  z
    .object({
      settlementId: id.optional(),
      amount: positiveMoney,
      method: paymentMethod,
      paymentAccountId: id.optional(),
      externalReference: optionalText(150),
      reason: z.string().trim().min(1).max(500),
      refundedAt: transactionTime,
      idempotencyKey: z.uuid().optional(),
    })
    .strict()
    .refine((v) => v.method === 'CASH' || Boolean(v.externalReference), {
      path: ['externalReference'],
      message: 'Online refunds require a reference',
    })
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

export class PaymentHistoryResponseDto extends createZodDto(
  z.object({
    refundSettlements: z
      .array(
        z.object({
          id: z.uuid(),
          changeId: z.uuid(),
          agreedAmount: money,
          retainedFee: money,
          refundTiming: refundTiming.nullable(),
          refundDueAt: z.iso.datetime().nullable(),
          refundedAmount: money,
          remainingAmount: money,
        }),
      )
      .optional(),
    financialAdjustmentsTotal: z
      .string()
      .regex(/^-?\d{1,10}\.\d{2}$/)
      .optional(),
    reservation: z.object({
      id,
      bookingReference: z.string(),
      totalAmount: money,
      additionalChargesTotal: money.optional(),
    }),
    paymentSummary: paymentSummarySchema,
    payments: z.array(paymentResponse),
  }),
) {}

export class RecordPaymentResponseDto extends createZodDto(
  paymentMutationResponse,
) {}

export class PaymentMutationResponseDto extends createZodDto(
  paymentMutationResponse,
) {}

export class RefundEvidenceResponseDto extends createZodDto(
  z.object({ url: z.url(), expiresAt: z.iso.datetime() }),
) {}

export class PaymentEvidenceResponseDto extends createZodDto(
  z.object({ url: z.url(), expiresAt: z.iso.datetime() }),
) {}
