import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { guestPhoneInputSchema } from '../../guests/guest-normalization';
import { bookingExtraSelectionsSchema } from '../../reservations/dto/reservations.dto';
import { stayTimePolicySchema } from '../../reservations/stay-schedule';
import { bookingPaymentPublicSnapshotSchema } from '../../reservations/booking-payment-snapshot';
import { voucherCodeSchema } from '../../vouchers/dto/vouchers.dto';
const uuid = z.uuid();
const reason = z.string().trim().min(1).max(1000);
const money = z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/);
const paymentOption = z.enum(['FULL', 'DOWNPAYMENT']);
const refundTiming = z.enum(['NOW', 'CHECK_IN_DAY']);
export const feeQuoteSchema = z.object({
  version: z.literal(2),
  configuredFee: money,
  appliedFee: money,
  refundableBeforeFee: money,
  revisedCharges: money,
  revisedPayable: money,
  netRefund: money,
  balanceDue: money,
  availablePayments: money,
  paymentOption: paymentOption.nullable(),
  depositPercentage: z.number().int().min(1).max(100).nullable(),
  proposedDownpayment: money,
  requiredPayment: money,
  paymentShortfall: money,
  fullPaymentAmount: money,
  acceptedPaymentAmounts: z.array(money).max(2),
});
export class BookingFeePolicyResponseDto extends createZodDto(
  z.object({
    currency: z.literal('PHP'),
    bookingChangeFee: money,
    bookingCancellationFee: money,
    approvalRequired: z.literal(true),
  }),
) {}
const token = z.string().regex(/^[a-f0-9]{64}$/);
export const submissionEligibilitySchema = z.object({
  canSubmit: z.boolean(),
  reason: z.enum(['OPEN', 'CUTOFF_PASSED']),
  cutoffAt: z.iso.datetime().nullable(),
  serverNow: z.iso.datetime(),
});
const identity = z
  .object({
    bookingReference: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^MUNI-[A-F0-9]{16}$/),
    email: z
      .email()
      .max(320)
      .transform((v) => v.toLowerCase()),
  })
  .strict();
export class BookingOtpDto extends createZodDto(identity) {}
export class VerifyBookingOtpDto extends createZodDto(
  identity.extend({ otp: z.string().regex(/^\d{6}$/) }),
) {}
export class BookingTokenResponseDto extends createZodDto(
  z.object({ managementToken: token, expiresAt: z.iso.datetime() }),
) {}
export class BookingOtpResponseDto extends createZodDto(
  z.object({ message: z.string() }),
) {}
export const detailsSchema = z
  .object({
    packageId: uuid,
    startDate: z.iso.date(),
    endDate: z.iso.date().optional(),
    guestCount: z.number().int().min(1).max(1000),
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: z
      .email()
      .max(320)
      .transform((v) => v.toLowerCase())
      .nullable(),
    phone: guestPhoneInputSchema,
    specialRequests: z.string().trim().max(2000).nullable().optional(),
    selectedExtras: bookingExtraSelectionsSchema,
    voucherCode: voucherCodeSchema.nullable().optional(),
  })
  .strict()
  .refine((v) => !v.endDate || v.endDate > v.startDate, {
    path: ['endDate'],
    message: 'End date must follow start date',
  });
export class BookingPreviewDto extends createZodDto(
  z
    .object({
      kind: z.enum(['AMENDMENT', 'CANCELLATION']),
      paymentOption: paymentOption.optional(),
      refundTiming: refundTiming.optional(),
      details: detailsSchema.optional(),
    })
    .strict()
    .superRefine((v, c) => {
      if (v.kind === 'AMENDMENT' && !v.details)
        c.addIssue({
          code: 'custom',
          path: ['details'],
          message: 'Required for amendment',
        });
      if (v.kind === 'CANCELLATION' && v.details)
        c.addIssue({
          code: 'custom',
          path: ['details'],
          message: 'Not allowed for cancellation',
        });
      if (v.kind === 'CANCELLATION' && v.paymentOption)
        c.addIssue({
          code: 'custom',
          path: ['paymentOption'],
          message: 'Not allowed for cancellation',
        });
      if (v.kind === 'CANCELLATION' && v.refundTiming)
        c.addIssue({
          code: 'custom',
          path: ['refundTiming'],
          message: 'Not allowed for cancellation',
        });
    }),
) {}
export class SubmitBookingChangeDto extends createZodDto(
  z
    .object({
      previewToken: token,
      acknowledgeFees: z.literal(true),
      reason,
      idempotencyKey: uuid,
    })
    .strict(),
) {}
export class BookingDecisionDto extends createZodDto(
  z
    .object({
      internalReason: reason,
      guestMessage: reason,
      agreedRefundAmount: money,
      waiveFee: z.boolean().optional(),
      waiverReason: reason.optional(),
      idempotencyKey: uuid,
    })
    .strict(),
) {}
export class DirectBookingChangeDto extends createZodDto(
  BookingDecisionDto.schema.extend({
    previewToken: token,
    refundTiming: refundTiming.optional(),
  }),
) {}
export class RejectBookingChangeDto extends createZodDto(
  z.object({ internalReason: reason, guestMessage: reason }).strict(),
) {}
export class BookingHoldDto extends createZodDto(
  z
    .object({
      internalReason: reason,
      guestMessage: reason,
      idempotencyKey: uuid,
    })
    .strict(),
) {}
export class BookingChangeParamsDto extends createZodDto(
  z.object({ id: uuid }),
) {}
export class BookingChangeListQueryDto extends createZodDto(
  z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      status: z
        .enum([
          'PENDING',
          'AWAITING_CONTACT',
          'AWAITING_PAYMENT',
          'APPROVED',
          'REJECTED',
          'WITHDRAWN',
          'SUPERSEDED',
          'EXPIRED',
        ])
        .optional(),
    })
    .strict(),
) {}
export const guestChangeSchema = z.object({
  id: uuid,
  reservationId: uuid,
  kind: z.enum(['AMENDMENT', 'CANCELLATION', 'REVISION_HOLD']),
  status: z.enum([
    'PENDING',
    'AWAITING_CONTACT',
    'AWAITING_PAYMENT',
    'APPROVED',
    'REJECTED',
    'WITHDRAWN',
    'SUPERSEDED',
    'EXPIRED',
  ]),
  source: z.enum(['GUEST', 'STAFF']),
  bookingVersion: z.number().int(),
  paymentOption: paymentOption.nullable(),
  refundTiming: refundTiming.nullable(),
  paymentRequiredAmount: money.nullable(),
  paymentFullAmount: money.nullable(),
  paymentDueAt: z.iso.datetime().nullable(),
  cutoffDays: z.number().int().min(0).max(365).nullable(),
  cutoffAt: z.iso.datetime().nullable(),
  approvedAt: z.iso.datetime().nullable(),
  proposal: bookingPaymentPublicSnapshotSchema
    .extend({ schedule: stayTimePolicySchema.optional() })
    .nullable(),
  feeQuote: feeQuoteSchema.nullable().optional(),
  guestReason: z.string().nullable(),
  guestMessage: z.string().nullable(),
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
  settlement: z
    .object({
      id: uuid,
      agreedAmount: money,
      retainedFee: money,
      configuredFee: money.nullable().optional(),
      appliedFee: money.nullable().optional(),
      waivedFee: money.nullable().optional(),
      refundTiming: refundTiming.nullable(),
      refundDueAt: z.iso.datetime().nullable(),
      refundedAmount: money,
      remainingAmount: money,
    })
    .nullable(),
});
export class GuestBookingChangeResponseDto extends createZodDto(
  guestChangeSchema,
) {}
export class StaffBookingChangeResponseDto extends createZodDto(
  guestChangeSchema.extend({
    internalReason: z.string().nullable(),
    actorUserId: uuid.nullable(),
    approvedByUserId: uuid.nullable(),
    waiverReason: z.string().nullable().optional(),
  }),
) {}
export class GuestBookingChangeListDto extends createZodDto(
  z.object({
    data: z.array(guestChangeSchema),
    page: z.number(),
    limit: z.number(),
    total: z.number(),
  }),
) {}
export class StaffBookingChangeListDto extends createZodDto(
  z.object({
    data: z.array(StaffBookingChangeResponseDto.schema),
    page: z.number(),
    limit: z.number(),
    total: z.number(),
  }),
) {}
export class BookingPreviewResponseDto extends createZodDto(
  z.object({
    previewToken: token,
    expiresAt: z.iso.datetime(),
    bookingVersion: z.number(),
    kind: z.enum(['AMENDMENT', 'CANCELLATION']),
    proposal: bookingPaymentPublicSnapshotSchema
      .extend({ schedule: stayTimePolicySchema.optional() })
      .nullable(),
    feeQuote: feeQuoteSchema,
    maximumRefund: money,
    balanceDue: money,
    paymentOption: paymentOption.nullable(),
    depositPercentage: z.number().int().min(1).max(100).nullable(),
    requiredPayment: money,
    paymentShortfall: money,
    fullPaymentAmount: money,
    acceptedPaymentAmounts: z.array(money).max(2),
    refundTimingOptions: z.array(refundTiming).max(2),
    refundTiming: refundTiming.nullable(),
    submissionEligibility: submissionEligibilitySchema,
  }),
) {}

export class BookingHoldParamsDto extends createZodDto(
  z.object({ id: z.uuid(), changeId: z.uuid() }),
) {}
export class BookingRevisionsResponseDto extends createZodDto(
  z.object({
    data: z.array(
      z.object({
        id: z.uuid(),
        reservationId: z.uuid(),
        version: z.number().int(),
        source: z.enum(['INITIAL', 'GUEST', 'STAFF']),
        actorUserId: z.uuid().nullable(),
        reason: z.string(),
        changeId: z.uuid().nullable(),
        before: z.json(),
        after: z.json(),
        createdAt: z.iso.datetime(),
      }),
    ),
  }),
) {}
