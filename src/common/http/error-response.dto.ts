import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const validationIssueSchema = z.object({
  code: z.string(),
  message: z.string(),
  path: z.array(z.union([z.string(), z.number()])),
});

export class HttpErrorResponseDto extends createZodDto(
  z.object({
    statusCode: z.number().int(),
    message: z.union([z.string(), z.array(z.string())]),
    error: z.string().optional(),
    errors: z.array(validationIssueSchema).optional(),
  }),
) {}
