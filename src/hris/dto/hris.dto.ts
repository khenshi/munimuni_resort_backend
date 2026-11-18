import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const dateSchema = z.iso.date();
const text = z.string().trim().min(1).max(100);
const reason = z.string().trim().min(1).max(1000);
export const employmentTypeSchema = z.enum([
  'REGULAR',
  'PROBATIONARY',
  'CONTRACT',
  'SEASONAL',
  'PART_TIME',
]);
export const staffSchema = z.object({
  employeeNumber: z.string().trim().min(1).max(50),
  firstName: text,
  lastName: text,
  email: z.email(),
  phone: z.string().trim().min(1).max(50),
  emergencyContactName: z.string().trim().min(1).max(200),
  emergencyContactPhone: z.string().trim().min(1).max(50),
  departmentId: z.uuid(),
  jobTitleId: z.uuid(),
  employmentType: employmentTypeSchema,
  startDate: dateSchema,
});
export class CreateStaffDto extends createZodDto(staffSchema) {}
export class UpdateStaffDto extends createZodDto(
  staffSchema
    .partial()
    .extend({ version: z.number().int().positive(), reason })
    .refine((v) => Object.keys(v).length > 2, 'Provide a changed field'),
) {}
export class LinkStaffDto extends createZodDto(
  z.object({
    userId: z.uuid().nullable(),
    version: z.number().int().positive(),
    reason,
  }),
) {}
export class EmploymentDto extends createZodDto(
  z
    .object({
      status: z.enum(['ACTIVE', 'ENDED']),
      endDate: dateSchema.nullable(),
      version: z.number().int().positive(),
      reason,
    })
    .refine(
      (v) => (v.status === 'ENDED' ? v.endDate !== null : v.endDate === null),
      'Ended employment requires an end date; active employment has no end date',
    ),
) {}
export class IdDto extends createZodDto(z.object({ id: z.uuid() })) {}
export class CatalogDto extends createZodDto(
  z.object({ name: text, active: z.boolean().default(true) }),
) {}
export class DepartmentDto extends createZodDto(
  z.object({
    name: text,
    active: z.boolean().default(true),
    housekeepingEnabled: z.boolean().default(false),
  }),
) {}
export class ManagerDto extends createZodDto(
  z.object({ userId: z.uuid(), assigned: z.boolean() }),
) {}
export class StaffQueryDto extends createZodDto(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    departmentId: z.uuid().optional(),
    status: z.enum(['ACTIVE', 'ENDED']).optional(),
    search: z.string().trim().min(1).max(100).optional(),
  }),
) {}
export class RangeQueryDto extends createZodDto(
  z
    .object({
      from: dateSchema,
      to: dateSchema,
      staffId: z.uuid().optional(),
      departmentId: z.uuid().optional(),
    })
    .refine(
      (v) =>
        v.to >= v.from &&
        (Date.parse(v.to) - Date.parse(v.from)) / 86400000 <= 92,
      'Range must be ordered and at most 93 days',
    ),
) {}
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const templateSchema = z
  .object({
    name: text,
    startTime: time,
    endTime: time,
    overnight: z.boolean(),
    active: z.boolean().default(true),
  })
  .refine(
    (v) => (v.overnight ? v.endTime <= v.startTime : v.endTime > v.startTime),
    'Shift must last more than zero and at most 24 hours',
  );
export class TemplateDto extends createZodDto(templateSchema) {}
export const rosterEntrySchema = z.discriminatedUnion('kind', [
  z.object({ staffId: z.uuid(), date: dateSchema, kind: z.literal('DAY_OFF') }),
  z
    .object({
      staffId: z.uuid(),
      date: dateSchema,
      kind: z.literal('SHIFT'),
      startsAt: z.iso.datetime({ offset: true }),
      endsAt: z.iso.datetime({ offset: true }),
      templateId: z.uuid().optional(),
    })
    .refine(
      (v) =>
        Date.parse(v.endsAt) > Date.parse(v.startsAt) &&
        Date.parse(v.endsAt) - Date.parse(v.startsAt) <= 86400000,
      'Invalid shift duration',
    ),
]);
export const rosterEntriesSchema = z.array(rosterEntrySchema).max(700);
export class RosterDto extends createZodDto(
  z.object({
    departmentId: z.uuid(),
    weekStart: dateSchema,
    version: z.number().int().nonnegative(),
    entries: rosterEntriesSchema,
  }),
) {}
export class PublishDto extends createZodDto(
  z.object({
    version: z.number().int().positive(),
    correctionReason: reason.optional(),
  }),
) {}
export const attendanceSchema = z
  .object({
    outcome: z.enum(['PRESENT', 'ABSENT', 'EXCUSED']),
    actualStart: z.iso.datetime({ offset: true }).nullable(),
    actualEnd: z.iso.datetime({ offset: true }).nullable(),
    breakMinutes: z.number().int().min(0).max(1440),
  })
  .superRefine((v, c) => {
    if (
      v.outcome !== 'PRESENT' &&
      (v.actualStart || v.actualEnd || v.breakMinutes)
    )
      c.addIssue({
        code: 'custom',
        message: 'Absent/excused records cannot contain times or breaks',
      });
    if (
      v.actualStart &&
      v.actualEnd &&
      (Date.parse(v.actualEnd) <= Date.parse(v.actualStart) ||
        v.breakMinutes >
          (Date.parse(v.actualEnd) - Date.parse(v.actualStart)) / 60000)
    )
      c.addIssue({
        code: 'custom',
        message: 'Invalid attendance times or breaks',
      });
    if ((!v.actualStart || !v.actualEnd) && v.breakMinutes)
      c.addIssue({
        code: 'custom',
        message: 'Break minutes require complete times',
      });
  });
export class AttendanceDto extends createZodDto(attendanceSchema) {}
export class CorrectionDto extends createZodDto(
  z.object({
    version: z.number().int().positive(),
    proposal: attendanceSchema,
    reason,
  }),
) {}
export class ReviewDto extends createZodDto(
  z
    .object({
      decision: z.enum(['APPROVED', 'REJECTED']),
      reason: reason.optional(),
    })
    .superRefine((value, context) => {
      if (value.decision === 'REJECTED' && !value.reason)
        context.addIssue({
          code: 'custom',
          path: ['reason'],
          message: 'Rejection reason is required',
        });
    }),
) {}
export class LeaveDto extends createZodDto(
  z
    .object({
      staffId: z.uuid().optional(),
      from: dateSchema,
      to: dateSchema,
      reason,
    })
    .refine(
      (v) =>
        v.to >= v.from &&
        (Date.parse(v.to) - Date.parse(v.from)) / 86400000 <= 365,
      'Invalid leave range (maximum 366 days)',
    ),
) {}
export class ReasonDto extends createZodDto(z.object({ reason })) {}
export class WithdrawalDto extends createZodDto(
  z.object({ reason: reason.optional() }),
) {}

// Responses deliberately enumerate fields; no persistence objects bypass serialization.
export const staffResponseSchema = staffSchema.extend({
  email: z.email().optional(),
  phone: z.string().min(1).max(50).optional(),
  emergencyContactName: z.string().min(1).max(200).optional(),
  emergencyContactPhone: z.string().min(1).max(50).optional(),
  id: z.uuid(),
  status: z.enum(['ACTIVE', 'ENDED']),
  endDate: dateSchema.nullable(),
  userId: z.uuid().nullable(),
  version: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export class StaffResponseDto extends createZodDto(staffResponseSchema) {}
export class StaffListDto extends createZodDto(
  z.object({
    data: z.array(staffResponseSchema),
    pagination: z.object({
      page: z.number(),
      limit: z.number(),
      total: z.number(),
      totalPages: z.number(),
    }),
  }),
) {}
export const catalogResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
});
export const departmentResponse = catalogResponse.extend({
  housekeepingEnabled: z.boolean(),
});
export class CatalogResponseDto extends createZodDto(catalogResponse) {}
export class CatalogListDto extends createZodDto(z.array(catalogResponse)) {}
export class DepartmentResponseDto extends createZodDto(departmentResponse) {}
export class DepartmentListDto extends createZodDto(
  z.array(departmentResponse),
) {}
export class TemplateResponseDto extends createZodDto(
  templateSchema.safeExtend({ id: z.uuid() }),
) {}
export class TemplateListDto extends createZodDto(
  z.array(templateSchema.safeExtend({ id: z.uuid() })),
) {}
export class RosterResponseDto extends createZodDto(
  z.object({
    id: z.uuid(),
    departmentId: z.uuid(),
    weekStart: dateSchema,
    version: z.number(),
    publishedVersion: z.number(),
    draft: rosterEntriesSchema,
  }),
) {}
export const attendanceResponse = z.object({
  id: z.uuid(),
  dutyId: z.uuid(),
  version: z.number(),
  outcome: z.string(),
  actualStart: z.iso.datetime().nullable(),
  actualEnd: z.iso.datetime().nullable(),
  breakMinutes: z.number(),
  workedMinutes: z.number(),
  lateMinutes: z.number(),
  undertimeMinutes: z.number(),
});
export class AttendanceResponseDto extends createZodDto(attendanceResponse) {}
export const dutyResponse = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  rosterId: z.uuid(),
  date: dateSchema,
  kind: z.string(),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  released: z.boolean(),
  attendance: attendanceResponse.nullable(),
  attendanceState: z.enum([
    'PENDING',
    'INCOMPLETE',
    'RECORDED',
    'NOT_REQUIRED',
  ]),
});
export class DutyListDto extends createZodDto(z.array(dutyResponse)) {}
export const leaveResponse = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  from: dateSchema,
  to: dateSchema,
  reason,
  requestedBy: z.uuid(),
  status: z.string(),
  reviewedBy: z.uuid().nullable(),
  reviewReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export class LeaveResponseDto extends createZodDto(leaveResponse) {}
export class LeaveListDto extends createZodDto(z.array(leaveResponse)) {}
export const correctionResponse = z.object({
  id: z.uuid(),
  attendanceId: z.uuid(),
  baseVersion: z.number(),
  requestedBy: z.uuid(),
  proposal: attendanceSchema,
  reason: z.string(),
  status: z.string(),
  reviewedBy: z.uuid().nullable(),
  reviewReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export class CorrectionResponseDto extends createZodDto(correctionResponse) {}
export class CorrectionListDto extends createZodDto(
  z.array(correctionResponse),
) {}
export class SummaryDto extends createZodDto(
  z.object({
    scheduled: z.number(),
    pending: z.number(),
    incomplete: z.number(),
    present: z.number(),
    absent: z.number(),
    excused: z.number(),
    dayOffs: z.number(),
    leaveDays: z.number(),
    workedMinutes: z.number(),
    lateMinutes: z.number(),
    undertimeMinutes: z.number(),
  }),
) {}
export class HistoryDto extends createZodDto(
  z.array(
    z.object({
      version: z.number(),
      actorId: z.uuid(),
      reason: z.string().nullable(),
      createdAt: z.iso.datetime(),
      snapshot: z.record(z.string(), z.unknown()),
    }),
  ),
) {}
export class StaffHistoryDto extends createZodDto(
  z.array(
    z.object({
      version: z.number(),
      actorId: z.uuid(),
      actor: z.object({
        id: z.uuid(),
        firstName: z.string(),
        lastName: z.string(),
        email: z.email(),
      }),
      reason: z.string().nullable(),
      createdAt: z.iso.datetime(),
      snapshot: z.record(z.string(), z.unknown()),
    }),
  ),
) {}
export class ManagerListDto extends createZodDto(
  z.array(z.object({ departmentId: z.uuid(), userId: z.uuid() })),
) {}
export class RosterListDto extends createZodDto(
  z.array(RosterResponseDto.schema),
) {}

export class RequestHistoryDto extends createZodDto(
  z.array(
    z.object({
      id: z.uuid(),
      actorId: z.uuid(),
      status: z.string(),
      reason: z.string(),
      createdAt: z.iso.datetime(),
    }),
  ),
) {}
export class UserOptionsQueryDto extends createZodDto(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().min(1).max(100).optional(),
  }),
) {}
export class UserOptionsDto extends createZodDto(
  z.object({
    data: z.array(
      z.object({
        id: z.uuid(),
        firstName: z.string(),
        lastName: z.string(),
        email: z.email(),
        role: z.string(),
        status: z.string(),
        staffId: z.uuid().nullable(),
      }),
    ),
    pagination: z.object({
      page: z.number(),
      limit: z.number(),
      total: z.number(),
      totalPages: z.number(),
    }),
  }),
) {}
