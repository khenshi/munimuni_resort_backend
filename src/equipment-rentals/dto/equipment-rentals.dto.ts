import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { rentalRateSnapshotSchema } from '../rental-rate';
const money = z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/);
export const rentalCatalogRateSchema = z
  .object({
    pricingMode: z.enum(['PER_INTERVAL', 'PER_HOUR', 'PER_DAY', 'PER_USE']),
    price: money,
    intervalMinutes: z.number().int().min(1).max(1440).nullable(),
  })
  .strict();
export class IssueEquipmentRentalDto extends createZodDto(
  z
    .object({
      reservationId: z.uuid(),
      equipmentTypeId: z.uuid(),
      quantity: z.number().int().min(1).max(10000),
      blocks: z.number().int().min(1).max(1440).default(1),
      equipmentAssetIds: z
        .array(z.uuid())
        .max(10000)
        .default([])
        .refine(
          (ids) => new Set(ids).size === ids.length,
          'Asset IDs must be unique',
        ),
      expectedRate: rentalCatalogRateSchema,
      payment: z
        .object({
          amount: money.refine(
            (value) => value !== '0.00',
            'Full payment is required',
          ),
          method: z.enum([
            'CASH',
            'BANK_TRANSFER',
            'E_WALLET',
            'CARD',
            'OTHER',
          ]),
          externalReference: z
            .string()
            .trim()
            .min(1)
            .max(150)
            .nullable()
            .optional(),
        })
        .strict(),
      idempotencyKey: z.uuid(),
    })
    .strict(),
) {}
export class EquipmentRentalIdDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}
export class EquipmentRentalAvailabilityDto extends createZodDto(
  z.object({
    equipmentTypeId: z.uuid(),
    evaluatedAt: z.iso.datetime(),
    timezone: z.literal('Asia/Manila'),
    openingTime: z.string(),
    cutoffTime: z.string(),
    withinOperatingHours: z.boolean(),
    rentable: z.boolean(),
    trackingMode: z.enum(['INDIVIDUAL', 'QUANTITY']),
    availableQuantity: z.number().int().nonnegative(),
    rate: rentalCatalogRateSchema.nullable(),
  }),
) {}
export class EquipmentRentalResponseDto extends createZodDto(
  z.object({
    id: z.uuid(),
    reference: z.string(),
    reservationId: z.uuid(),
    equipmentTypeId: z.uuid(),
    equipmentTypeName: z.string(),
    trackingMode: z.enum(['INDIVIDUAL', 'QUANTITY']),
    quantity: z.number().int().positive(),
    returnedQuantity: z.number().int().nonnegative(),
    status: z.enum(['ISSUED', 'RETURNED']),
    serviceDate: z.iso.date(),
    openingTime: z.string(),
    cutoffTime: z.string(),
    timezone: z.literal('Asia/Manila'),
    issuedAt: z.iso.datetime(),
    dueAt: z.iso.datetime(),
    returnedAt: z.iso.datetime().nullable(),
    issuedByUserId: z.uuid(),
    equipmentAssetIds: z.array(z.uuid()),
    charges: z.array(
      z.object({
        id: z.uuid(),
        kind: z.enum(['INITIAL', 'EXTENSION', 'EXTRA']),
        amount: money,
        reason: z.string().nullable(),
        rateSnapshot: rentalRateSnapshotSchema.nullable(),
      }),
    ),
    payments: z.array(
      z.object({
        id: z.uuid(),
        reference: z.string(),
        amount: money,
        method: z.enum(['CASH', 'BANK_TRANSFER', 'E_WALLET', 'CARD', 'OTHER']),
        externalReference: z.string().nullable(),
        receivedAt: z.iso.datetime(),
        voidedAt: z.iso.datetime().nullable(),
      }),
    ),
    paymentSummary: z.object({
      chargedAmount: money,
      paidAmount: money,
      balanceDue: money,
    }),
  }),
) {}
