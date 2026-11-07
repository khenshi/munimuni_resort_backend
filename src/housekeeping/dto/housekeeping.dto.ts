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
const dispositionType = z.enum([
  'CONSUME',
  'RETURN_TO_STOCK',
  'KEEP_IN_ROOM',
  'TRANSFER',
  'DISPOSE',
]);
const dispositionLocation = z.enum(['LAUNDRY', 'MAINTENANCE']);
const dispositionResponseLocation = z.enum([
  'ROOM',
  'LAUNDRY',
  'MAINTENANCE',
  'GENERAL_USE',
]);
const previewBlocker = z.object({
  code: z.string(),
  message: z.string(),
});
const previewMaterialSummary = z.object({
  id,
  sku: z.string(),
  name: z.string(),
  kind: z.enum(['CONSUMABLE', 'REUSABLE']),
  unit: z.object({
    id,
    code: z.string(),
    symbol: z.string().nullable(),
  }),
  isActive: z.boolean(),
});
const previewHolding = z.object({
  id,
  material: previewMaterialSummary,
  quantity: z.string(),
  location: z.enum(['ROOM', 'LAUNDRY', 'MAINTENANCE', 'GENERAL_USE']),
  accommodationUnitId: id.nullable(),
  housekeepingTaskId: id.nullable(),
});
const dispositionResponse = z.object({
  id,
  sourceHoldingId: id,
  materialId: id,
  type: dispositionType,
  quantity: z.string(),
  destinationLocation: dispositionResponseLocation.nullable(),
  reason: z.string().nullable(),
  createdByUserId: id,
  createdAt: z.iso.datetime(),
});
const taskTypeSummary = z.object({
  id,
  code: z.string(),
  name: z.string(),
});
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
const materialQuantity = z
  .string()
  .trim()
  .regex(/^\d{1,11}(\.\d{1,3})?$/, 'Use a quantity with at most 3 decimals')
  .refine((value) => Number(value) > 0, 'Quantity must be greater than zero');
const nonNegativeMaterialQuantity = z
  .string()
  .trim()
  .regex(/^\d{1,11}(\.\d{1,3})?$/, 'Use a quantity with at most 3 decimals')
  .refine((value) => Number(value) >= 0, 'Quantity must not be negative');
const taskMaterialRequirement = z.object({
  material: z.object({
    id,
    sku: z.string(),
    name: z.string(),
    kind: z.enum(['CONSUMABLE', 'REUSABLE']),
    unit: z.object({
      id,
      code: z.string(),
      symbol: z.string().nullable(),
    }),
    isActive: z.boolean(),
  }),
  quantity: z.string(),
});
const taskMaterialInput = z.object({
  materialId: id,
  quantity: materialQuantity,
});
const roomInspectionInput = z.object({
  materialId: id,
  usableQuantity: nonNegativeMaterialQuantity,
  missingQuantity: nonNegativeMaterialQuantity.default('0'),
  damagedQuantity: nonNegativeMaterialQuantity.default('0'),
  note: z.string().trim().max(500).nullable().optional(),
});
const roomInspectionResponse = z.object({
  materialId: id,
  usableQuantity: z.string(),
  missingQuantity: z.string(),
  damagedQuantity: z.string(),
  note: z.string().nullable(),
  createdByUserId: id,
  createdAt: z.iso.datetime(),
});

const taskStartPreviewMaterial = z.object({
  material: previewMaterialSummary,
  required: z.string(),
  available: z.string(),
  shortage: z.string(),
  issueQuantity: z.string(),
});

const taskStartPreview = z.object({
  taskId: id,
  version: z.number().int().positive(),
  status: taskStatus,
  canStart: z.boolean(),
  requiresInspection: z.boolean(),
  blockers: z.array(previewBlocker),
  materials: z.array(taskStartPreviewMaterial),
  roomTargets: z.array(
    z.object({
      materialId: id,
      targetQuantity: z.string(),
      currentRoomQuantity: z.string(),
    }),
  ),
  roomHoldings: z.array(previewHolding),
});

const taskCompletionPreview = z.object({
  taskId: id,
  version: z.number().int().positive(),
  status: taskStatus,
  canComplete: z.boolean(),
  blockers: z.array(previewBlocker),
  outstandingHoldings: z.array(previewHolding),
});

const roomInventoryMaterial = z.object({
  material: previewMaterialSummary,
  standardQuantity: z.string(),
  additionQuantity: z.string(),
  targetQuantity: z.string(),
  roomQuantity: z.string(),
  shortage: z.string(),
  excess: z.string(),
  holdings: z.array(previewHolding),
});

const roomInventory = z.object({
  accommodationUnit: unitSummary,
  materials: z.array(roomInventoryMaterial),
});

export const housekeepingTaskSchema = z.object({
  id,
  version: z.number().int().positive(),
  source: taskSource,
  status: taskStatus,
  priority: taskPriority,
  taskType: taskTypeSummary.nullable(),
  materials: z.array(taskMaterialRequirement),
  roomMaterialTargets: z.array(
    z.object({ materialId: id, quantity: z.string() }),
  ),
  roomInspections: z.array(roomInspectionResponse),
  dispositions: z.array(dispositionResponse),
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
    taskTypeId: id.optional(),
    priority: taskPriority.default('NORMAL'),
    notes: z.string().trim().max(2000).nullable().optional(),
    additionalMaterials: z.array(taskMaterialInput).max(100).optional(),
  }),
) {}

export class ReplaceHousekeepingTaskMaterialsDto extends createZodDto(
  z.object({
    materials: z.array(taskMaterialInput).max(100),
  }),
) {}

export class AmendHousekeepingTaskRequirementsDto extends createZodDto(
  z.object({
    materials: z.array(taskMaterialInput).max(100),
    reason: z.string().trim().min(1).max(500),
    expectedVersion: z.number().int().positive().optional(),
  }),
) {}

export class HousekeepingTaskStartPreviewResponseDto extends createZodDto(
  taskStartPreview,
) {}

export class StartHousekeepingTaskDto extends createZodDto(
  z.object({
    operationKey: id.optional(),
    expectedVersion: z.number().int().positive().optional(),
    inspection: z.array(roomInspectionInput).max(100).default([]),
  }),
) {}

export class HousekeepingTaskCompletionPreviewResponseDto extends createZodDto(
  taskCompletionPreview,
) {}

export class HousekeepingRoomInventoryResponseDto extends createZodDto(
  roomInventory,
) {}

export class AssignHousekeepingTaskDto extends createZodDto(
  z.object({ assignedToStaffId: id.nullable() }).strict(),
) {}

const taskDispositionInput = z
  .object({
    sourceHoldingId: id,
    type: dispositionType,
    quantity: materialQuantity,
    destinationLocation: dispositionLocation.optional(),
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((item, context) => {
    if (item.type === 'TRANSFER' && !item.destinationLocation)
      context.addIssue({
        code: 'custom',
        path: ['destinationLocation'],
        message: 'Transfers require a processing destination',
      });
    if (item.type !== 'TRANSFER' && item.destinationLocation)
      context.addIssue({
        code: 'custom',
        path: ['destinationLocation'],
        message: 'Only transfers may specify a destination',
      });
    if (item.type === 'DISPOSE' && !item.reason)
      context.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Disposal requires a reason',
      });
  });

export class CancelHousekeepingTaskDto extends createZodDto(
  z
    .object({
      operationKey: id.optional(),
      expectedVersion: z.number().int().positive().optional(),
      reason: z.string().trim().min(1).max(500),
      dispositions: z.array(taskDispositionInput).max(100).default([]),
      verifyRoomReady: z.boolean().default(false),
      readinessReason: z.string().trim().min(1).max(500).optional(),
    })
    .superRefine((data, context) => {
      if (data.verifyRoomReady && !data.readinessReason)
        context.addIssue({
          code: 'custom',
          path: ['readinessReason'],
          message: 'Room readiness verification requires a reason',
        });
    }),
) {}

export class CompleteHousekeepingTaskDto extends createZodDto(
  z
    .object({
      operationKey: id.optional(),
      expectedVersion: z.number().int().positive().optional(),
      dispositions: z.array(taskDispositionInput).max(100).default([]),
    })
    .superRefine((data, context) => {
      const ids = data.dispositions.map((item) => item.sourceHoldingId);
      if (new Set(ids).size !== ids.length) {
        context.addIssue({
          code: 'custom',
          path: ['dispositions'],
          message: 'Each issued holding may be settled only once',
        });
      }
    }),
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
      taskTypeId: id.optional(),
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
