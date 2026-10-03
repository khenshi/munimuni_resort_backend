import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const bookingReference = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^MUNI-[A-F0-9]{16}$/));
const email = z
  .email()
  .max(320)
  .transform((value) => value.trim().toLowerCase());
const money = z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/);
const positiveMoney = money.refine((value) => value !== '0.00', {
  message: 'Amount must be greater than zero',
});
const method = z.enum(['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD', 'OTHER']);
const proofAccess = z.object({
  url: z.url(),
  expiresAt: z.iso.datetime(),
});
const submission = z.object({
  id: z.uuid(),
  amount: money,
  purpose: z
    .enum([
      'RESERVATION_INITIAL',
      'RESERVATION_BALANCE',
      'RESERVATION_ADDITIONAL',
      'EQUIPMENT_RENTAL',
    ])
    .optional(),
  method,
  externalReference: z.string().nullable(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'SUPERSEDED']),
  submittedAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  rejectionReason: z.string().nullable(),
  proof: proofAccess,
});
const staffSummary = z.object({
  id: z.uuid(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.email(),
});
const reviewSubmission = submission.extend({
  reservation: z.object({
    id: z.uuid(),
    bookingReference: z.string(),
    contactName: z.string(),
    contactEmail: z.email().nullable(),
    totalAmount: money,
    requiredDepositAmount: money,
    paymentDeadline: z.iso.datetime().nullable(),
  }),
  reviewedBy: staffSummary.nullable(),
  paymentId: z.uuid().nullable(),
});

export class SubmitPaymentProofDto extends createZodDto(
  z
    .object({
      bookingReference,
      email,
      amount: positiveMoney,
      method,
      externalReference: z
        .string()
        .trim()
        .max(150)
        .transform((value) => value || null)
        .nullable()
        .optional(),
      idempotencyKey: z.uuid().optional(),
    })
    .refine(
      ({ method, externalReference }) =>
        method === 'CASH' || Boolean(externalReference),
      {
        path: ['externalReference'],
        message: 'Online payments require a reference',
      },
    ),
) {}

export class LookupPaymentSubmissionsDto extends createZodDto(
  z.object({ bookingReference, email }),
) {}

export class PaymentSubmissionResponseDto extends createZodDto(submission) {}

export class PaymentSubmissionListResponseDto extends createZodDto(
  z.object({ submissions: z.array(submission) }),
) {}

export class PaymentSubmissionIdParamsDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}

export class ListPaymentSubmissionsQueryDto extends createZodDto(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z
      .enum(['PENDING', 'APPROVED', 'REJECTED', 'SUPERSEDED'])
      .default('PENDING'),
  }),
) {}

export class StaffPaymentSubmissionResponseDto extends createZodDto(
  reviewSubmission,
) {}

export class StaffPaymentSubmissionListResponseDto extends createZodDto(
  z.object({
    data: z.array(reviewSubmission),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}

export class RejectPaymentSubmissionDto extends createZodDto(
  z.object({ reason: z.string().trim().min(1).max(500) }),
) {}
