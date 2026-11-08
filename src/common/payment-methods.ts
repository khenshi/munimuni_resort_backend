import { BadRequestException } from '@nestjs/common';
import { PaymentMethod } from '../generated/prisma/enums';
import { z } from 'zod';

export const paymentMethodSchema = z.enum(PaymentMethod);
export type PaymentMethodValue = z.infer<typeof paymentMethodSchema>;

export function usesPaymentAccount(method: string) {
  return method === 'BANK_TRANSFER' || method === 'E_WALLET';
}

export function assertExternalReference(
  method: string,
  externalReference: string | null | undefined,
  message = 'Online payments require a reference',
) {
  if (method !== 'CASH' && !externalReference?.trim())
    throw new BadRequestException(message);
}
