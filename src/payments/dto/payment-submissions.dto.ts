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
  method,
  externalReference: z.string().nullable(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
  submittedAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  rejectionReason: z.string().nullable(),
  proof: proofAccess,
});

export class SubmitPaymentProofDto extends createZodDto(
  z.object({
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
  }),
) {}

export class LookupPaymentSubmissionsDto extends createZodDto(
  z.object({ bookingReference, email }),
) {}

export class PaymentSubmissionResponseDto extends createZodDto(submission) {}

export class PaymentSubmissionListResponseDto extends createZodDto(
  z.object({ submissions: z.array(submission) }),
) {}
