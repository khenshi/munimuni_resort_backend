import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from '../audit.constants';

const auditActorSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  firstName: z.string(),
  lastName: z.string(),
});

const auditLogSchema = z.object({
  id: z.uuid(),
  actor: auditActorSchema.nullable(),
  action: z.enum(AUDIT_ACTIONS),
  targetType: z.enum(AUDIT_TARGET_TYPES),
  targetId: z.uuid().nullable(),
  targetLabel: z.string().nullable(),
  details: z.record(z.string(), z.unknown()).nullable(),
  detailLabels: z.record(z.string(), z.string()),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export class ListAuditLogsQueryDto extends createZodDto(
  z
    .object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      actorId: z.uuid().optional(),
      action: z.enum(AUDIT_ACTIONS).optional(),
      targetType: z.enum(AUDIT_TARGET_TYPES).optional(),
      targetId: z.uuid().optional(),
      from: z.iso.datetime({ offset: true }).optional(),
      to: z.iso.datetime({ offset: true }).optional(),
    })
    .refine(({ from, to }) => !from || !to || new Date(from) <= new Date(to), {
      message: '`from` must be before or equal to `to`',
    }),
) {}

export class AuditLogListResponseDto extends createZodDto(
  z.object({
    data: z.array(auditLogSchema),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}
