import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const baseHealthSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  timestamp: z.iso.datetime(),
  uptime: z.number().nonnegative(),
});

export class LivenessDto extends createZodDto(baseHealthSchema) {}

export class ReadinessDto extends createZodDto(
  baseHealthSchema.extend({
    checks: z.object({ database: z.literal('up') }),
  }),
) {}
