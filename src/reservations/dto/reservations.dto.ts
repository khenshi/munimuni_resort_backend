import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { stayScheduleSchema } from '../stay-schedule';
import { guestPhoneInputSchema } from '../../guests/guest-normalization';
import { paymentSummarySchema } from '../../payments/dto/payments.dto';
import {
  bookingExtraSnapshotSchema,
  discountAllocationSchema,
  pricingBreakdownSchema,
  voucherSnapshotSchema,
} from '../booking-payment-snapshot';
import { voucherCodeSchema } from '../../vouchers/dto/vouchers.dto';

const id = z.uuid();
const date = z.iso.date();
const reservationStatus = z.enum([
  'CONFIRMED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
]);
const packageType = z.enum(['DAY_TOUR', 'OVERNIGHT']);
const pricingMode = z.enum(['PER_PERSON', 'FIXED']);
const bookingReferenceValue = z
  .string()
  .regex(/^MUNI-[A-F0-9]{16}$/, 'Use a valid MuniMuni booking reference');
const bookingReferenceInput = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(bookingReferenceValue);
const emailValue = z.email().max(320);
const emailInput = z
  .email()
  .max(320)
  .transform((value) => value.trim().toLowerCase());
const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional();
const money = z.string().regex(/^\d{1,10}\.\d{2}$/);
export const bookingExtraSelectionSchema = z.object({
  extraId: id,
  quantity: z.number().int().min(1).max(100).optional(),
});
export const bookingExtraSelectionsSchema = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}, z.array(bookingExtraSelectionSchema).max(20).default([]));
const availabilityReason = z.enum([
  'GUEST_LIMIT_EXCEEDED',
  'DAY_TOUR_CAPACITY_EXCEEDED',
  'ACCOMMODATION_UNAVAILABLE',
  'BOOKING_DATE_BLOCKED',
]);
const bookingDateBlockRange = z.object({
  startDate: date,
  endDate: date,
});
const occupantRegistrationSummary = z.object({
  expectedCount: z.number().int().positive(),
  registeredCount: z.number().int().nonnegative(),
  complete: z.boolean(),
});
const depositSummary = z.object({
  paymentOption: z.enum(['FULL', 'DOWNPAYMENT']).optional(),
  percentage: z.number().int().min(1).max(100),
  requiredAmount: money,
  satisfied: z.boolean(),
});

const publicReservationResponse = z.object({
  bookingVersion: z.number().int().nonnegative().optional(),
  changeStatus: z
    .enum(['NONE', 'PENDING_REVIEW', 'AWAITING_CONTACT'])
    .optional(),
  bookingReference: bookingReferenceValue,
  bookingType: z.enum(['ADVANCE_RESERVATION', 'WALK_IN']),
  status: reservationStatus,
  package: z.object({
    id,
    name: z.string(),
    type: packageType,
    pricingMode,
    basePrice: money.nullable(),
    additionalGuestPrice: money.nullable(),
    entrancePricePerGuest: money.nullable(),
    includedGuests: z.number().int().nonnegative().nullable(),
    inclusions: z.array(z.string()),
    accommodationRequirements: z.array(
      z.object({
        accommodationTypeId: id,
        accommodationTypeName: z.string(),
        maxGuestsPerUnit: z.number().int().positive(),
        quantity: z.number().int().positive(),
      }),
    ),
  }),
  stay: z.object({
    startDate: date,
    endDate: date,
    guestCount: z.number().int().positive(),
    numberOfNights: z.number().int().nonnegative(),
  }),
  schedule: stayScheduleSchema,
  lifecycle: z.object({
    checkedInAt: z.iso.datetime().nullable(),
    checkedOutAt: z.iso.datetime().nullable(),
  }),
  contact: z.object({
    firstName: z.string(),
    lastName: z.string(),
    email: emailValue.nullable(),
    phone: z.string(),
  }),
  specialRequests: z.string().nullable(),
  extras: z.array(bookingExtraSnapshotSchema),
  occupantRegistration: occupantRegistrationSummary,
  pricing: z.object({
    breakdown: pricingBreakdownSchema.nullable(),
    chargedEntranceGuestCount: z.number().int().nonnegative(),
    chargedAdditionalGuestCount: z.number().int().nonnegative(),
    packageSubtotal: money,
    entranceSubtotal: money,
    additionalGuestSubtotal: money,
    extrasSubtotal: money,
    voucher: voucherSnapshotSchema.nullable().optional(),
    discountAmount: money,
    discountAllocations: z.array(discountAllocationSchema),
    totalAmount: money,
  }),
  paymentSummary: paymentSummarySchema,
  deposit: depositSummary,
  createdAt: z.iso.datetime(),
});

export class CreatePublicReservationDto extends createZodDto(
  z
    .object({
      packageId: id,
      startDate: date,
      endDate: date.optional(),
      guestCount: z.number().int().min(1).max(1000),
      firstName: z.string().trim().min(1).max(100),
      lastName: z.string().trim().min(1).max(100),
      email: emailInput,
      phone: guestPhoneInputSchema,
      specialRequests: nullableText(2000),
      selectedExtras: bookingExtraSelectionsSchema,
      voucherCode: voucherCodeSchema.nullable().optional(),
    })
    .refine(({ startDate, endDate }) => !endDate || endDate > startDate, {
      path: ['endDate'],
      message: 'End date must be after start date',
    }),
) {}

const quoteInput = z
  .object({
    packageId: id,
    startDate: date,
    endDate: date.optional(),
    guestCount: z.number().int().min(1).max(1000),
    selectedExtras: bookingExtraSelectionsSchema,
    voucherCode: voucherCodeSchema.nullable().optional(),
  })
  .refine(({ startDate, endDate }) => !endDate || endDate > startDate, {
    path: ['endDate'],
    message: 'End date must be after start date',
  });

export class QuotePublicReservationDto extends createZodDto(quoteInput) {}

export class LookupPublicReservationDto extends createZodDto(
  z.object({ bookingReference: bookingReferenceInput }),
) {}

export class PublicReservationResponseDto extends createZodDto(
  publicReservationResponse,
) {}

export class PackageAvailabilityParamsDto extends createZodDto(
  z.object({
    slug: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .transform((value) => value.toLowerCase())
      .pipe(
        z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a URL-safe slug'),
      ),
  }),
) {}

export class CheckPackageAvailabilityQueryDto extends createZodDto(
  z
    .object({
      startDate: date,
      endDate: date.optional(),
      guestCount: z.coerce.number().int().min(1).max(1000).default(1),
    })
    .refine(({ startDate, endDate }) => !endDate || endDate > startDate, {
      path: ['endDate'],
      message: 'End date must be after start date',
    }),
) {}

export class PackageAvailabilityResponseDto extends createZodDto(
  z.object({
    package: z.object({
      id,
      slug: z.string(),
      type: packageType,
    }),
    startDate: date,
    endDate: date,
    requestedGuests: z.number().int().positive(),
    available: z.boolean(),
    unavailableReasons: z.array(availabilityReason),
    bookingDateBlock: bookingDateBlockRange.nullable(),
    dayTourCapacity: z
      .object({
        limit: z.number().int().positive(),
        reserved: z.number().int().nonnegative(),
        remaining: z.number().int().nonnegative(),
      })
      .nullable(),
    accommodationCapacity: z.array(
      z.object({
        accommodationTypeId: id,
        accommodationTypeName: z.string(),
        requiredUnits: z.number().int().positive(),
        activeUnits: z.number().int().nonnegative(),
        reservedUnits: z.number().int().nonnegative(),
        availableUnits: z.number().int().nonnegative(),
      }),
    ),
  }),
) {}

export class PublicReservationQuoteResponseDto extends createZodDto(
  z.object({
    package: z.object({
      id,
      name: z.string(),
      type: packageType,
      pricingMode,
      additionalGuestPrice: money.nullable(),
      includedGuests: z.number().int().nonnegative().nullable(),
      maxGuests: z.number().int().positive().nullable(),
    }),
    stay: z.object({
      startDate: date,
      endDate: date,
      guestCount: z.number().int().positive(),
      numberOfNights: z.number().int().nonnegative(),
    }),
    availability: z.object({
      available: z.boolean(),
      unavailableReasons: z.array(availabilityReason),
      bookingDateBlock: bookingDateBlockRange.nullable(),
      dayTourCapacity: z
        .object({
          limit: z.number().int().positive(),
          reserved: z.number().int().nonnegative(),
          remaining: z.number().int().nonnegative(),
        })
        .nullable(),
      accommodationCapacity: z.array(
        z.object({
          accommodationTypeId: id,
          accommodationTypeName: z.string(),
          requiredUnits: z.number().int().positive(),
          activeUnits: z.number().int().nonnegative(),
          reservedUnits: z.number().int().nonnegative(),
          availableUnits: z.number().int().nonnegative(),
        }),
      ),
    }),
    pricing: z.object({
      basePricePerNight: money.nullable(),
      breakdown: pricingBreakdownSchema,
      chargedEntranceGuestCount: z.number().int().nonnegative(),
      chargedAdditionalGuestCount: z.number().int().nonnegative(),
      packageSubtotal: money,
      entranceSubtotal: money,
      additionalGuestSubtotal: money,
      extrasSubtotal: money,
      voucher: voucherSnapshotSchema.nullable().optional(),
      discountAmount: money,
      discountAllocations: z.array(discountAllocationSchema),
      totalAmount: money,
    }),
    extras: z.array(bookingExtraSnapshotSchema),
    schedule: stayScheduleSchema,
    payment: z.object({
      fullPaymentRequired: z.boolean(),
      downpaymentPercentage: z.number().int().min(1).max(99).optional(),
      fullAmount: money.optional(),
      requiredAmount: money,
    }),
  }),
) {}

export class ReservationIdParamsDto extends createZodDto(z.object({ id })) {}

export class ListReservationsQueryDto extends createZodDto(
  z
    .object({
      search: z.string().trim().min(1).max(150).optional(),
      status: reservationStatus.optional(),
      bookingType: z.enum(['ADVANCE_RESERVATION', 'WALK_IN']).optional(),
      overdue: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .optional(),
      type: packageType.optional(),
      from: date.optional(),
      to: date.optional(),
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    })
    .refine(({ from, to }) => !from || !to || from <= to, {
      path: ['to'],
      message: '`to` must be after or equal to `from`',
    })
    .refine(
      ({ overdue, status }) =>
        overdue === undefined || !status || status === 'CHECKED_IN',
      {
        path: ['status'],
        message: '`overdue` requires CHECKED_IN status',
      },
    ),
) {}

export class UpdateReservationStatusDto extends createZodDto(
  z
    .object({
      status: z.literal('CANCELLED'),
      cancellation: z
        .object({
          previewToken: z.string().regex(/^[a-f0-9]{64}$/),
          internalReason: z.string().trim().min(1).max(1000),
          guestMessage: z.string().trim().min(1).max(1000),
          agreedRefundAmount: money,
          idempotencyKey: z.uuid(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .refine((v) => v.status !== 'CANCELLED' || !!v.cancellation, {
      path: ['cancellation'],
      message: 'Cancellation requires a preview, reason and settlement details',
    }),
) {}

export class UpdateReservationNotesDto extends createZodDto(
  z.object({ internalNotes: z.string().trim().max(2000).nullable() }),
) {}

export class ReplaceReservationAssignmentsDto extends createZodDto(
  z
    .object({
      assignments: z
        .array(
          z.object({
            accommodationTypeId: id,
            unitIds: z.array(id).max(100),
          }),
        )
        .max(100),
    })
    .superRefine(({ assignments }, context) => {
      const typeIds = assignments.map(
        ({ accommodationTypeId }) => accommodationTypeId,
      );
      if (new Set(typeIds).size !== typeIds.length) {
        context.addIssue({
          code: 'custom',
          path: ['assignments'],
          message: 'Each accommodation type may appear only once',
        });
      }
      const unitIds = assignments.flatMap(({ unitIds }) => unitIds);
      if (new Set(unitIds).size !== unitIds.length) {
        context.addIssue({
          code: 'custom',
          path: ['assignments'],
          message: 'Each physical unit may be assigned only once',
        });
      }
    }),
) {}

const staffReservationResponse = publicReservationResponse.extend({
  id,
  lifecycle: publicReservationResponse.shape.lifecycle.extend({
    checkedInByUserId: id.nullable(),
    checkedOutByUserId: id.nullable(),
  }),
  internalNotes: z.string().nullable(),
  unitAssignments: z.array(
    z.object({
      id,
      accommodationType: z.object({ id, name: z.string() }),
      unit: z.object({ id, code: z.string(), name: z.string() }),
    }),
  ),
  updatedAt: z.iso.datetime(),
});

export class StaffReservationResponseDto extends createZodDto(
  staffReservationResponse,
) {}

export class StaffReservationListResponseDto extends createZodDto(
  z.object({
    data: z.array(staffReservationResponse),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}
