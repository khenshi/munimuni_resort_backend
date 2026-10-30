import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { stayTimeSchema } from '../../reservations/stay-schedule';

const settingsFields = z.object({
  bookingChangeFee: z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/),
  bookingCancellationFee: z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/),
  bookingChangeCutoffDays: z.number().int().min(0).max(365),
  bookingCancellationCutoffDays: z.number().int().min(0).max(365),
  bookingChangePaymentWindowMinutes: z.number().int().min(1).max(1440),
  rentalOpeningTime: stayTimeSchema,
  rentalCutoffTime: stayTimeSchema,
  overnightCheckInTime: stayTimeSchema,
  overnightCheckOutTime: stayTimeSchema,
  dayTourCheckInTime: stayTimeSchema,
  dayTourCheckOutTime: stayTimeSchema,
  checkoutHoldMinutes: z.number().int().min(1).max(60),
  dayTourDailyCapacity: z.number().int().min(1).max(10_000),
  reservationDownpaymentPercentage: z.number().int().min(1).max(99),
});

export class ResortSettingsResponseDto extends createZodDto(
  settingsFields.extend({ updatedAt: z.iso.datetime() }),
) {}

export class UpdateResortSettingsDto extends createZodDto(
  settingsFields
    .partial()
    .strict()
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      {
        message: 'At least one setting must be provided',
      },
    ),
) {}
