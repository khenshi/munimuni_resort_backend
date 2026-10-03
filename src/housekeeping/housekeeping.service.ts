import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { dateOnly, manilaDate } from '../hris/hris.rules';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import type {
  AssignHousekeepingTaskDto,
  CancelHousekeepingTaskDto,
  CreateHousekeepingTaskDto,
  HousekeepingAssigneeListQueryDto,
  HousekeepingAssigneeListResponseDto,
  HousekeepingTaskListResponseDto,
  HousekeepingTaskResponseDto,
  ListHousekeepingTasksQueryDto,
} from './dto/housekeeping.dto';

const openStatuses = ['PENDING', 'IN_PROGRESS'] as const;
const broadRoles = ['SUPERADMIN', 'ADMIN'];
const assigneeSelect = {
  id: true,
  employeeNumber: true,
  firstName: true,
  lastName: true,
  userId: true,
  status: true,
  startDate: true,
  endDate: true,
  departmentId: true,
  department: {
    select: {
      id: true,
      name: true,
      active: true,
      housekeepingEnabled: true,
    },
  },
  jobTitle: { select: { id: true, name: true } },
} satisfies Prisma.StaffProfileSelect;
const taskInclude = {
  accommodationUnit: {
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      accommodationType: { select: { id: true, name: true } },
    },
  },
  reservation: {
    select: { id: true, bookingReference: true, status: true },
  },
  assignedToStaff: { select: assigneeSelect },
  createdBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { key: true } },
    },
  },
  startedBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { key: true } },
    },
  },
  completedBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { key: true } },
    },
  },
  cancelledBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { key: true } },
    },
  },
} satisfies Prisma.HousekeepingTaskInclude;
type TaskRecord = Prisma.HousekeepingTaskGetPayload<{
  include: typeof taskInclude;
}>;
type AssigneeRecord = Prisma.StaffProfileGetPayload<{
  select: typeof assigneeSelect;
}>;
type Database = PrismaService | Prisma.TransactionClient;

@Injectable()
export class HousekeepingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async list(
    actor: AccessTokenPayload,
    query: ListHousekeepingTasksQueryDto,
  ): Promise<HousekeepingTaskListResponseDto> {
    const conditions: Prisma.HousekeepingTaskWhereInput[] = [];
    if (query.assignedToStaffId)
      conditions.push({ assignedToStaffId: query.assignedToStaffId });
    if (query.mine) {
      const own = await this.prisma.staffProfile.findUnique({
        where: { userId: actor.sub },
        select: { id: true },
      });
      conditions.push(
        own ? { assignedToStaffId: own.id } : { assignedToStaffId: { in: [] } },
      );
    }
    if (query.unassigned) conditions.push({ assignedToStaffId: null });
    if (query.needsReassignment) {
      const today = this.manilaToday();
      conditions.push({
        status: { in: [...openStatuses] },
        assignedToStaffId: { not: null },
        assignedToStaff: {
          is: {
            OR: [
              { status: { not: 'ACTIVE' } },
              { startDate: { gt: today } },
              { endDate: { lt: today } },
              {
                department: {
                  is: {
                    OR: [{ active: false }, { housekeepingEnabled: false }],
                  },
                },
              },
            ],
          },
        },
      });
    }
    const where: Prisma.HousekeepingTaskWhereInput = {
      status: query.status,
      priority: query.priority,
      source: query.source,
      accommodationUnitId: query.accommodationUnitId,
      reservationId: query.reservationId,
      accommodationUnit: query.accommodationTypeId
        ? { accommodationTypeId: query.accommodationTypeId }
        : undefined,
      AND: conditions.length ? conditions : undefined,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.housekeepingTask.findMany({
        where,
        include: taskInclude,
        orderBy: [
          { status: 'asc' },
          { priority: 'desc' },
          { createdAt: 'asc' },
          { id: 'asc' },
        ],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.housekeepingTask.count({ where }),
    ]);
    return {
      data: rows.map((row) => this.toResponse(row)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findOne(id: string): Promise<HousekeepingTaskResponseDto> {
    return this.toResponse(await this.findTask(this.prisma, id));
  }

  async assignees(
    actor: AccessTokenPayload,
    query: HousekeepingAssigneeListQueryDto,
  ): Promise<HousekeepingAssigneeListResponseDto> {
    this.assertSupervisor(actor);
    const now = new Date();
    const today = this.manilaToday(now);
    let departmentFilter: Prisma.StringFilter | string | undefined;
    if (this.isBroad(actor)) {
      departmentFilter = query.departmentId;
    } else {
      const managed = await this.managedDepartmentIds(this.prisma, actor.sub);
      if (query.departmentId && !managed.includes(query.departmentId))
        throw new NotFoundException(
          'Department not found or outside your management scope',
        );
      departmentFilter = query.departmentId ?? { in: managed };
    }
    const searchConditions = query.search
      ? {
          OR: [
            {
              employeeNumber: {
                contains: query.search,
                mode: 'insensitive' as const,
              },
            },
            {
              firstName: {
                contains: query.search,
                mode: 'insensitive' as const,
              },
            },
            {
              lastName: {
                contains: query.search,
                mode: 'insensitive' as const,
              },
            },
          ],
        }
      : undefined;
    const where: Prisma.StaffProfileWhereInput = {
      status: 'ACTIVE',
      startDate: { lte: today },
      OR: [{ endDate: null }, { endDate: { gte: today } }],
      department: {
        is: {
          active: true,
          housekeepingEnabled: true,
          id: departmentFilter,
        },
      },
      ...(searchConditions ? { AND: [searchConditions] } : {}),
    };
    const [staff, total] = await this.prisma.$transaction([
      this.prisma.staffProfile.findMany({
        where,
        select: assigneeSelect,
        orderBy: [
          { lastName: 'asc' },
          { firstName: 'asc' },
          { employeeNumber: 'asc' },
        ],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.staffProfile.count({ where }),
    ]);
    const staffIds = staff.map((employee) => employee.id);
    const [taskCounts, duties, leaves] = staffIds.length
      ? await Promise.all([
          this.prisma.housekeepingTask.groupBy({
            by: ['assignedToStaffId'],
            where: {
              assignedToStaffId: { in: staffIds },
              status: { in: [...openStatuses] },
            },
            _count: { _all: true },
          }),
          this.prisma.staffDuty.findMany({
            where: {
              staffId: { in: staffIds },
              released: false,
              OR: [
                {
                  kind: 'SHIFT',
                  startsAt: { lte: now },
                  endsAt: { gt: now },
                },
                { kind: 'DAY_OFF', date: today },
              ],
            },
            select: {
              staffId: true,
              kind: true,
              startsAt: true,
              endsAt: true,
              attendance: { select: { outcome: true } },
            },
          }),
          this.prisma.staffLeave.findMany({
            where: {
              staffId: { in: staffIds },
              status: 'APPROVED',
              from: { lte: today },
              to: { gte: today },
            },
            select: { staffId: true },
          }),
        ])
      : [[], [], []];
    const countByStaff = new Map(
      taskCounts.map((entry) => [entry.assignedToStaffId, entry._count._all]),
    );
    const dayOffStaff = new Set(
      duties
        .filter((duty) => duty.kind === 'DAY_OFF')
        .map((duty) => duty.staffId),
    );
    const leaveStaff = new Set(leaves.map((leave) => leave.staffId));
    const dutyByStaff = new Map<string, (typeof duties)[number]>();
    for (const duty of duties)
      if (duty.kind === 'SHIFT' && duty.startsAt && duty.endsAt)
        dutyByStaff.set(duty.staffId, duty);
    return {
      data: staff.map((employee) => {
        const duty = dutyByStaff.get(employee.id);
        const warnings: Array<
          | 'APPROVED_LEAVE'
          | 'DAY_OFF'
          | 'NO_CURRENT_SHIFT'
          | 'ABSENT_ATTENDANCE'
          | 'EXCUSED_ATTENDANCE'
        > = [];
        if (leaveStaff.has(employee.id)) warnings.push('APPROVED_LEAVE');
        if (dayOffStaff.has(employee.id)) warnings.push('DAY_OFF');
        if (!duty) warnings.push('NO_CURRENT_SHIFT');
        if (duty?.attendance?.outcome === 'ABSENT')
          warnings.push('ABSENT_ATTENDANCE');
        if (duty?.attendance?.outcome === 'EXCUSED')
          warnings.push('EXCUSED_ATTENDANCE');
        return {
          ...this.toStaffSummary(employee),
          openTaskCount: countByStaff.get(employee.id) ?? 0,
          currentShift:
            duty?.startsAt && duty.endsAt
              ? {
                  startsAt: duty.startsAt.toISOString(),
                  endsAt: duty.endsAt.toISOString(),
                }
              : null,
          availabilityWarnings: warnings,
        };
      }),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async createManual(
    actor: AccessTokenPayload,
    dto: CreateHousekeepingTaskDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const unit = await tx.accommodationUnit.findUnique({
          where: { id: dto.accommodationUnitId },
          select: { id: true },
        });
        if (!unit) throw new NotFoundException('Accommodation unit not found');
        await this.lockUnit(tx, unit.id);
        const task = await tx.housekeepingTask.create({
          data: {
            accommodationUnitId: unit.id,
            source: 'MANUAL',
            priority: dto.priority,
            notes: dto.notes ?? null,
            createdByUserId: actor.sub,
          },
          include: taskInclude,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'HOUSEKEEPING_TASK_CREATED',
            targetType: 'HOUSEKEEPING_TASK',
            targetId: task.id,
            details: { source: task.source, accommodationUnitId: unit.id },
            context,
          },
          tx,
        );
        return this.toResponse(task);
      });
    } catch (error) {
      this.throwIfOpenTaskConflict(error);
      throw error;
    }
  }

  async claim(
    actor: AccessTokenPayload,
    id: string,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    return this.staffSensitiveMutation(id, async (tx) => {
      const before = await this.findTask(tx, id);
      if (
        !openStatuses.includes(before.status as (typeof openStatuses)[number])
      )
        throw new ConflictException(
          'Only open housekeeping tasks can be claimed',
        );
      const employee = await tx.staffProfile.findUnique({
        where: { userId: actor.sub },
        select: assigneeSelect,
      });
      if (!employee || !this.isEligible(employee, new Date()))
        throw new ForbiddenException(
          'A linked, eligible staff profile is required to claim work',
        );
      if (before.assignedToStaffId === employee.id)
        return this.toResponse(before);
      if (before.assignedToStaffId)
        throw new ConflictException('Housekeeping task is already assigned');
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: { assignedToStaffId: employee.id },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_CLAIMED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: { before: null, after: employee.id },
          context,
        },
        tx,
      );
      await this.notifications?.publish(tx, {
        actorUserId: actor.sub,
        action: 'HOUSEKEEPING_TASK_CLAIMED',
        targetType: 'HOUSEKEEPING_TASK',
        targetId: id,
        details: { before: null, after: employee.id },
      });
      return this.toResponse(after);
    });
  }

  async assign(
    actor: AccessTokenPayload,
    id: string,
    dto: AssignHousekeepingTaskDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    this.assertSupervisor(actor);
    return this.staffSensitiveMutation(id, async (tx) => {
      const before = await this.findTask(tx, id);
      if (
        !openStatuses.includes(before.status as (typeof openStatuses)[number])
      )
        throw new ConflictException(
          'Only open housekeeping tasks can be assigned',
        );
      const assignee = dto.assignedToStaffId
        ? await tx.staffProfile.findUnique({
            where: { id: dto.assignedToStaffId },
            select: assigneeSelect,
          })
        : null;
      if (dto.assignedToStaffId && !assignee)
        throw new BadRequestException('Assignee staff profile was not found');
      const departments = [
        before.assignedToStaff?.departmentId,
        assignee?.departmentId,
      ].filter((value): value is string => Boolean(value));
      await this.assertManagedDepartments(actor, departments, tx);
      if (assignee && !this.isEligible(assignee, new Date()))
        throw new BadRequestException(
          'Assignee must have active, started employment in an active housekeeping department',
        );
      if (before.assignedToStaffId === dto.assignedToStaffId)
        return this.toResponse(before);
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: { assignedToStaffId: dto.assignedToStaffId },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_ASSIGNED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: {
            before: before.assignedToStaffId,
            after: dto.assignedToStaffId,
          },
          context,
        },
        tx,
      );
      await this.notifications?.publish(tx, {
        actorUserId: actor.sub,
        action: 'HOUSEKEEPING_TASK_ASSIGNED',
        targetType: 'HOUSEKEEPING_TASK',
        targetId: id,
        details: {
          before: before.assignedToStaffId,
          after: dto.assignedToStaffId,
        },
      });
      return this.toResponse(after);
    });
  }

  async start(
    actor: AccessTokenPayload,
    id: string,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    return this.staffSensitiveMutation(id, async (tx) => {
      const before = await this.findTask(tx, id);
      if (before.status === 'IN_PROGRESS') {
        await this.assertCanOperate(tx, actor, before);
        return this.toResponse(before);
      }
      if (before.status !== 'PENDING')
        throw new ConflictException(
          'Only pending housekeeping tasks can be started',
        );
      await this.assertCanOperate(tx, actor, before);
      const now = new Date();
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: {
          status: 'IN_PROGRESS',
          startedAt: now,
          startedByUserId: actor.sub,
        },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_STARTED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: { startedAt: now.toISOString() },
          context,
        },
        tx,
      );
      return this.toResponse(after);
    });
  }

  async complete(
    actor: AccessTokenPayload,
    id: string,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    return this.staffSensitiveMutation(id, async (tx) => {
      const before = await this.findTask(tx, id);
      if (before.status === 'COMPLETED') return this.toResponse(before);
      if (before.status !== 'IN_PROGRESS')
        throw new ConflictException(
          'Only in-progress housekeeping tasks can be completed',
        );
      await this.assertCanOperate(tx, actor, before);
      const now = new Date();
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          completedAt: now,
          completedByUserId: actor.sub,
        },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_COMPLETED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: { completedAt: now.toISOString() },
          context,
        },
        tx,
      );
      return this.toResponse(after);
    });
  }

  async cancel(
    actor: AccessTokenPayload,
    id: string,
    dto: CancelHousekeepingTaskDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    return this.staffSensitiveMutation(id, async (tx) => {
      const before = await this.findTask(tx, id);
      if (before.status === 'CANCELLED') return this.toResponse(before);
      if (
        !openStatuses.includes(before.status as (typeof openStatuses)[number])
      )
        throw new ConflictException(
          'Only open housekeeping tasks can be cancelled',
        );
      if (before.assignedToStaff) {
        if (!this.isBroad(actor) && actor.role !== 'MANAGER')
          throw new ForbiddenException(
            'Only a department manager or administrator can cancel assigned work',
          );
        await this.assertManagedDepartments(
          actor,
          [before.assignedToStaff.departmentId],
          tx,
        );
      }
      const now = new Date();
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelledByUserId: actor.sub,
          cancellationReason: dto.reason,
        },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_CANCELLED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: {
            cancellationReason: dto.reason,
            cancelledAt: now.toISOString(),
          },
          context,
        },
        tx,
      );
      return this.toResponse(after);
    });
  }

  async createCheckoutTasks(
    tx: Prisma.TransactionClient,
    reservationId: string,
    unitIds: string[],
    actorUserId: string,
    context: SessionContext,
  ): Promise<void> {
    for (const accommodationUnitId of [...new Set(unitIds)].sort()) {
      const existing = await tx.housekeepingTask.findFirst({
        where: { accommodationUnitId, status: { in: [...openStatuses] } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, reservationId: true, source: true },
      });
      if (existing) {
        if (!existing.reservationId) {
          await tx.housekeepingTask.update({
            where: { id: existing.id },
            data: { reservationId },
          });
          await this.audit.record(
            {
              actorUserId,
              action: 'HOUSEKEEPING_TASK_CHECKOUT_ASSOCIATED',
              targetType: 'HOUSEKEEPING_TASK',
              targetId: existing.id,
              details: { reservationId, source: existing.source },
              context,
            },
            tx,
          );
        }
        continue;
      }
      const task = await tx.housekeepingTask.create({
        data: {
          accommodationUnitId,
          reservationId,
          source: 'CHECKOUT',
          priority: 'NORMAL',
          notes: 'Turnover cleaning after checkout',
          createdByUserId: actorUserId,
        },
        select: { id: true },
      });
      await this.audit.record(
        {
          actorUserId,
          action: 'HOUSEKEEPING_TASK_CREATED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: task.id,
          details: { source: 'CHECKOUT', reservationId, accommodationUnitId },
          context,
        },
        tx,
      );
    }
  }

  private async findTask(database: Database, id: string): Promise<TaskRecord> {
    const task = await database.housekeepingTask.findUnique({
      where: { id },
      include: taskInclude,
    });
    if (!task) throw new NotFoundException('Housekeeping task not found');
    return task;
  }

  private async assertCanOperate(
    tx: Prisma.TransactionClient,
    actor: AccessTokenPayload,
    task: TaskRecord,
  ): Promise<void> {
    const assignee = task.assignedToStaff;
    if (!assignee)
      throw new ConflictException(
        'Assign an eligible employee before operating this task',
      );
    if (assignee.userId !== actor.sub) {
      if (!this.isSupervisor(actor))
        throw new ForbiddenException(
          'Only the assigned employee or an authorized supervisor can operate this task',
        );
      await this.assertManagedDepartments(actor, [assignee.departmentId], tx);
    }
    if (!this.isEligible(assignee, new Date()))
      throw new ConflictException(
        'The assigned employee is no longer eligible; reassign this task before continuing',
      );
  }

  private isEligible(staff: AssigneeRecord, now: Date): boolean {
    const today = manilaDate(now);
    return (
      staff.status === 'ACTIVE' &&
      dateOnly(staff.startDate) <= today &&
      (!staff.endDate || dateOnly(staff.endDate) >= today) &&
      staff.department.active &&
      staff.department.housekeepingEnabled
    );
  }

  private assertSupervisor(actor: AccessTokenPayload): void {
    if (!this.isSupervisor(actor))
      throw new ForbiddenException(
        'Housekeeping assignment requires an assigned department manager or administrator',
      );
  }

  private isSupervisor(actor: AccessTokenPayload): boolean {
    return (
      (this.isBroad(actor) || actor.role === 'MANAGER') &&
      actor.permissions.includes('housekeeping:assign')
    );
  }

  private isBroad(actor: AccessTokenPayload): boolean {
    return broadRoles.includes(actor.role);
  }

  private async assertManagedDepartments(
    actor: AccessTokenPayload,
    departmentIds: string[],
    database: Database,
  ): Promise<void> {
    if (this.isBroad(actor)) return;
    if (actor.role !== 'MANAGER')
      throw new ForbiddenException(
        'This operation requires a department manager or administrator',
      );
    const managed = await this.managedDepartmentIds(database, actor.sub);
    if (departmentIds.some((id) => !managed.includes(id)))
      throw new NotFoundException(
        'Staff profile not found or outside your management scope',
      );
  }

  private async managedDepartmentIds(
    database: Database,
    userId: string,
  ): Promise<string[]> {
    const rows = await database.departmentManager.findMany({
      where: { userId },
      select: { departmentId: true },
    });
    return rows.map((row) => row.departmentId);
  }

  private async staffSensitiveMutation<T>(
    id: string,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(20260814)::text AS lock`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(20261001)::text AS lock`;
        await this.lockTask(tx, id);
        return operation(tx);
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  private manilaToday(now = new Date()): Date {
    return new Date(`${manilaDate(now)}T00:00:00.000Z`);
  }

  private async lockTask(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`housekeeping-task:${id}`}, 0))::text AS lock`,
    );
  }

  private async lockUnit(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${id}`}, 0))::text AS lock`,
    );
  }

  private throwIfOpenTaskConflict(error: unknown): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'The accommodation unit already has open housekeeping work',
      );
    }
  }

  private toStaffSummary(staff: AssigneeRecord) {
    return {
      id: staff.id,
      employeeNumber: staff.employeeNumber,
      firstName: staff.firstName,
      lastName: staff.lastName,
      department: { id: staff.department.id, name: staff.department.name },
      jobTitle: { id: staff.jobTitle.id, name: staff.jobTitle.name },
    };
  }

  private toResponse(task: TaskRecord): HousekeepingTaskResponseDto {
    const user = (
      value: TaskRecord['createdBy'] | TaskRecord['startedBy'] | null,
    ) =>
      value
        ? {
            id: value.id,
            firstName: value.firstName,
            lastName: value.lastName,
            role: value.role.key,
          }
        : null;
    const needsReassignment =
      openStatuses.includes(task.status as (typeof openStatuses)[number]) &&
      Boolean(
        task.assignedToStaff &&
        !this.isEligible(task.assignedToStaff, new Date()),
      );
    return {
      id: task.id,
      source: task.source,
      status: task.status,
      priority: task.priority,
      notes: task.notes,
      cancellationReason: task.cancellationReason,
      accommodationUnit: task.accommodationUnit,
      reservation: task.reservation,
      assignedTo: task.assignedToStaff
        ? this.toStaffSummary(task.assignedToStaff)
        : null,
      needsReassignment,
      createdBy: user(task.createdBy)!,
      startedAt: task.startedAt?.toISOString() ?? null,
      startedBy: user(task.startedBy),
      completedAt: task.completedAt?.toISOString() ?? null,
      completedBy: user(task.completedBy),
      cancelledAt: task.cancelledAt?.toISOString() ?? null,
      cancelledBy: user(task.cancelledBy),
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  }
}
