import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const id = z.uuid();
const pagination = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
const taskSource = z.enum(['CHECKOUT', 'MANUAL']);
const taskStatus = z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);
const openTaskStatus = z.enum(['PENDING', 'IN_PROGRESS']);
const taskPriority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const userSummary = z.object({
  id,
  firstName: z.string(),
  lastName: z.string(),
  role: z.string(),
});
const unitSummary = z.object({
  id,
  code: z.string(),
  name: z.string(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE']),
  accommodationType: z.object({ id, name: z.string() }),
});
const reservationSummary = z.object({
  id,
  bookingReference: z.string(),
  status: z.string(),
});

export const housekeepingTaskSchema = z.object({
  id,
  source: taskSource,
  status: taskStatus,
  priority: taskPriority,
  notes: z.string().nullable(),
  cancellationReason: z.string().nullable(),
  accommodationUnit: unitSummary,
  reservation: reservationSummary.nullable(),
  assignedTo: userSummary.nullable(),
  createdBy: userSummary,
  startedAt: z.iso.datetime().nullable(),
  startedBy: userSummary.nullable(),
  completedAt: z.iso.datetime().nullable(),
  completedBy: userSummary.nullable(),
  cancelledAt: z.iso.datetime().nullable(),
  cancelledBy: userSummary.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export class HousekeepingTaskIdParamsDto extends createZodDto(
  z.object({ id }),
) {}

export class CreateHousekeepingTaskDto extends createZodDto(
  z.object({
    accommodationUnitId: id,
    priority: taskPriority.default('NORMAL'),
    notes: z.string().trim().max(2000).nullable().optional(),
  }),
) {}

export class AssignHousekeepingTaskDto extends createZodDto(
  z.object({ assignedToUserId: id.nullable() }),
) {}

export class CancelHousekeepingTaskDto extends createZodDto(
  z.object({ reason: z.string().trim().min(1).max(500) }),
) {}

export class ListHousekeepingTasksQueryDto extends createZodDto(
  z.object({
    status: taskStatus.optional(),
    priority: taskPriority.optional(),
    source: taskSource.optional(),
    accommodationUnitId: id.optional(),
    accommodationTypeId: id.optional(),
    assignedToUserId: id.optional(),
    reservationId: id.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class HousekeepingTaskResponseDto extends createZodDto(
  housekeepingTaskSchema,
) {}

export class HousekeepingTaskListResponseDto extends createZodDto(
  z.object({ data: z.array(housekeepingTaskSchema), pagination }),
) {}

export { openTaskStatus };
