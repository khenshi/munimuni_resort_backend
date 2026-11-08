import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { rentalRateSnapshotSchema } from '../rental-rate';
import { receivingAccountSnapshotSchema } from '../../settings/dto/payment-accounts.dto';
import {
  paymentMethodSchema,
  usesPaymentAccount,
} from '../../common/payment-methods';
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
          method: paymentMethodSchema,
          paymentAccountId: z.uuid().optional(),
          externalReference: z
            .string()
            .trim()
            .min(1)
            .max(150)
            .nullable()
            .optional(),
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
    rentable: z
      .boolean()
      .describe(
        'Calculated from active type status; does not guarantee stock or an open rental window',
      ),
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
    returnedByUserId: z.uuid().nullable(),
    returnAssessment: z
      .object({
        assetConditions: z.array(
          z.object({
            equipmentAssetId: z.uuid(),
            condition: z.enum(['NEW', 'GOOD', 'FAIR', 'POOR', 'DAMAGED']),
          }),
        ),
        damagedQuantity: z.number().int().nonnegative(),
        note: z.string().nullable(),
      })
      .nullable(),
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
        method: paymentMethodSchema,
        receivingAccountId: z.uuid().nullable(),
        receivingAccountSnapshot: receivingAccountSnapshotSchema.nullable(),
        externalReference: z.string().nullable(),
        receivedAt: z.iso.datetime(),
        voidedAt: z.iso.datetime().nullable(),
        voidedByUserId: z.uuid().nullable(),
        voidReason: z.string().nullable(),
      }),
    ),
    paymentSummary: z.object({
      chargedAmount: money,
      paidAmount: money,
      balanceDue: money,
    }),
  }),
) {}

const paymentFields = z
  .object({
    amount: money.refine(
      (value) => value !== '0.00',
      'Amount must be positive',
    ),
    method: paymentMethodSchema,
    paymentAccountId: z.uuid().optional(),
    externalReference: z.string().trim().min(1).max(150).nullable().optional(),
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
  );
export class ReturnEquipmentRentalDto extends createZodDto(
  z
    .object({
      assetConditions: z
        .array(
          z
            .object({
              equipmentAssetId: z.uuid(),
              condition: z.enum(['NEW', 'GOOD', 'FAIR', 'POOR', 'DAMAGED']),
            })
            .strict(),
        )
        .max(10000)
        .default([])
        .refine(
          (rows) =>
            new Set(rows.map((row) => row.equipmentAssetId)).size ===
            rows.length,
          'Asset IDs must be unique',
        ),
      damagedQuantity: z.number().int().min(0).max(10000).default(0),
      note: z.string().trim().min(1).max(500).nullable().optional(),
      idempotencyKey: z.uuid(),
    })
    .strict(),
) {}
export class AddEquipmentRentalChargeDto extends createZodDto(
  z
    .object({
      amount: money.refine(
        (value) => value !== '0.00',
        'Charge must be positive',
      ),
      reason: z.string().trim().min(1).max(500),
      idempotencyKey: z.uuid(),
    })
    .strict(),
) {}
export class RecordEquipmentRentalPaymentDto extends createZodDto(
  paymentFields.extend({ idempotencyKey: z.uuid() }).strict(),
) {}
export class VoidEquipmentRentalPaymentDto extends createZodDto(
  z
    .object({
      reason: z.string().trim().min(1).max(500),
      idempotencyKey: z.uuid(),
    })
    .strict(),
) {}
export class EquipmentRentalPaymentParamsDto extends createZodDto(
  z.object({ id: z.uuid(), paymentId: z.uuid() }),
) {}
export class ExtendEquipmentRentalDto extends createZodDto(
  z
    .object({
      blocks: z.number().int().min(1).max(1440),
      expectedDueAt: z.iso.datetime(),
      expectedRate: rentalCatalogRateSchema,
      payment: paymentFields.strict(),
      idempotencyKey: z.uuid(),
    })
    .strict(),
) {}

export class ListEquipmentRentalsQueryDto extends createZodDto(
  z
    .object({
      status: z.enum(['ISSUED', 'RETURNED']).optional(),
      overdue: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .optional(),
      reservationId: z.uuid().optional(),
      equipmentTypeId: z.uuid().optional(),
      search: z.string().trim().min(1).max(150).optional(),
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    })
    .strict()
    .refine(({ from, to }) => !from || !to || from <= to, {
      path: ['to'],
      message: '`to` must be after or equal to `from`',
    })
    .refine(
      ({ overdue, status }) =>
        overdue === undefined || !status || status === 'ISSUED',
      { path: ['status'], message: '`overdue` requires ISSUED status' },
    ),
) {}
export class EquipmentRentalListResponseDto extends createZodDto(
  z.object({
    data: z.array(EquipmentRentalResponseDto.schema),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}
