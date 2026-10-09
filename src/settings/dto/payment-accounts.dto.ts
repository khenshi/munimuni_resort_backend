import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const receivingAccountSnapshotSchema = z.object({
  institution: z.string().trim().min(1).max(100),
  method: z.enum(['BANK_TRANSFER', 'E_WALLET']),
  accountName: z.string().trim().min(1).max(150),
  accountNumber: z.string().trim().min(1).max(100),
});
const accountFields = receivingAccountSnapshotSchema.extend({
  instructions: z.string().trim().max(2000).nullable().optional(),
  position: z.number().int().min(0).max(10000),
  isActive: z.boolean(),
});
const publicAccount = receivingAccountSnapshotSchema.extend({
  id: z.uuid(),
  instructions: z.string().nullable(),
  position: z.number().int(),
  qr: z
    .object({ url: z.url(), width: z.number().int(), height: z.number().int() })
    .nullable(),
});
export class CreatePaymentAccountDto extends createZodDto(
  accountFields
    .extend({
      position: accountFields.shape.position.default(0),
      isActive: accountFields.shape.isActive.default(true),
    })
    .strict(),
) {}
export class UpdatePaymentAccountDto extends createZodDto(
  accountFields
    .partial()
    .strict()
    .refine(
      (value) => Object.values(value).some((v) => v !== undefined),
      'At least one field must be provided',
    ),
) {}
export class PaymentAccountParamsDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}
export class ApproveOnlinePaymentDto extends createZodDto(
  z.object({ paymentAccountId: z.uuid() }).strict(),
) {}
export class PublicPaymentAccountListResponseDto extends createZodDto(
  z.object({ data: z.array(publicAccount) }),
) {}
export class PaymentAccountResponseDto extends createZodDto(
  publicAccount.extend({
    isActive: z.boolean(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
) {}
export class PaymentAccountListResponseDto extends createZodDto(
  z.object({ data: z.array(PaymentAccountResponseDto.schema) }),
) {}
