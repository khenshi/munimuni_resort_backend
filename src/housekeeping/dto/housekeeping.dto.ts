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
const taskPriority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const userSummary = z.object({
  id,
  firstName: z.string(),
  lastName: z.string(),
  role: z.string(),
});
export const housekeepingStaffSummary = z.object({
  id,
  employeeNumber: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  department: z.object({ id, name: z.string() }),
  jobTitle: z.object({ id, name: z.string() }),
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
  assignedTo: housekeepingStaffSummary.nullable(),
  needsReassignment: z.boolean(),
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

const queryFlag = z.preprocess(
  (value) => (value === 'true' ? true : value === 'false' ? false : value),
  z.boolean().optional(),
);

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
  z.object({ assignedToStaffId: id.nullable() }).strict(),
) {}

export class CancelHousekeepingTaskDto extends createZodDto(
  z.object({ reason: z.string().trim().min(1).max(500) }),
) {}

export class ListHousekeepingTasksQueryDto extends createZodDto(
  z
    .object({
      status: taskStatus.optional(),
      priority: taskPriority.optional(),
      source: taskSource.optional(),
      accommodationUnitId: id.optional(),
      accommodationTypeId: id.optional(),
      assignedToStaffId: id.optional(),
      mine: queryFlag,
      unassigned: queryFlag,
      needsReassignment: queryFlag,
      reservationId: id.optional(),
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    })
    .strict()
    .superRefine((query, context) => {
      const filters = [
        query.assignedToStaffId !== undefined,
        query.mine === true,
        query.unassigned === true,
        query.needsReassignment === true,
      ].filter(Boolean).length;
      if (filters > 1)
        context.addIssue({
          code: 'custom',
          message:
            'Use only one of assignedToStaffId, mine, unassigned, or needsReassignment',
        });
    }),
) {}

export class HousekeepingAssigneeListQueryDto extends createZodDto(
  z
    .object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().min(1).max(100).optional(),
      departmentId: id.optional(),
    })
    .strict(),
) {}

const currentShiftSchema = z.object({
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
});
const availabilityWarningSchema = z.enum([
  'APPROVED_LEAVE',
  'DAY_OFF',
  'NO_CURRENT_SHIFT',
  'ABSENT_ATTENDANCE',
  'EXCUSED_ATTENDANCE',
]);
export const housekeepingAssigneeSchema = housekeepingStaffSummary.extend({
  openTaskCount: z.number().int().nonnegative(),
  currentShift: currentShiftSchema.nullable(),
  availabilityWarnings: z.array(availabilityWarningSchema),
});

export class HousekeepingTaskResponseDto extends createZodDto(
  housekeepingTaskSchema,
) {}

export class HousekeepingTaskListResponseDto extends createZodDto(
  z.object({ data: z.array(housekeepingTaskSchema), pagination }),
) {}

export class HousekeepingAssigneeListResponseDto extends createZodDto(
  z.object({ data: z.array(housekeepingAssigneeSchema), pagination }),
) {}
