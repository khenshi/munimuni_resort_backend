import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { stayTimeSchema } from '../../reservations/stay-schedule';

const settingsFields = z.object({
  rentalOpeningTime: stayTimeSchema,
  rentalCutoffTime: stayTimeSchema,
  overnightCheckInTime: stayTimeSchema,
  overnightCheckOutTime: stayTimeSchema,
  dayTourCheckInTime: stayTimeSchema,
  dayTourCheckOutTime: stayTimeSchema,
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
