import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const weekday = z.enum([
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
]);
const fields = z.object({
  name: z.string().trim().min(1).max(150),
  unit: z.enum(['PER_PACKAGE', 'PER_NIGHT', 'PER_GUEST']),
  amount: z
    .string()
    .regex(/^\d{1,10}(\.\d{1,2})?$/)
    .refine((value) => Number(value) > 0),
  kind: z.enum(['DATE_RANGE', 'WEEKDAY']),
  startDate: z.iso.date().nullable().optional(),
  endDate: z.iso.date().nullable().optional(),
  dayOfWeek: weekday.nullable().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});
export const priceRuleShape = fields.superRefine((value, ctx) => {
  if (
    value.kind === 'DATE_RANGE' &&
    (!value.startDate || !value.endDate || value.dayOfWeek != null)
  )
    ctx.addIssue({
      code: 'custom',
      message: 'Date ranges require both dates and no weekday',
    });
  if (value.kind === 'WEEKDAY' && value.dayOfWeek == null)
    ctx.addIssue({
      code: 'custom',
      message: 'Weekday rules require a weekday',
    });
  if (value.startDate && value.endDate && value.startDate >= value.endDate)
    ctx.addIssue({
      code: 'custom',
      message: 'End date must be after start date',
    });
});
export class CreatePriceRuleDto extends createZodDto(priceRuleShape) {}
export class UpdatePriceRuleDto extends createZodDto(
  fields
    .partial()
    .extend({ reason: z.string().trim().min(1).max(1000).optional() })
    .refine((v) => Object.keys(v).some((key) => key !== 'reason'), {
      message: 'At least one field must be provided',
    }),
) {}
export class PriceRuleParamsDto extends createZodDto(
  z.object({ id: z.uuid(), ruleId: z.uuid() }),
) {}
const response = fields.extend({
  id: z.uuid(),
  packageId: z.uuid(),
  amount: z.string(),
  startDate: z.iso.date().nullable(),
  endDate: z.iso.date().nullable(),
  dayOfWeek: weekday.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export class PriceRuleResponseDto extends createZodDto(response) {}
export class PriceRuleListResponseDto extends createZodDto(
  z.object({ data: z.array(response) }),
) {}
