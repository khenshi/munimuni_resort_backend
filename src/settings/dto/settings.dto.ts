import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const settingsFields = z.object({
  dayTourDailyCapacity: z.number().int().min(1).max(10_000),
  reservationDepositPercentage: z.number().int().min(1).max(100),
  reservationPaymentWindowHours: z.number().int().min(1).max(720),
});

export class ResortSettingsResponseDto extends createZodDto(
  settingsFields.extend({ updatedAt: z.iso.datetime() }),
) {}

export class UpdateResortSettingsDto extends createZodDto(
  settingsFields
    .partial()
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      {
        message: 'At least one setting must be provided',
      },
    ),
) {}
