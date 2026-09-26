import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import type {
  AssignHousekeepingTaskDto,
  CancelHousekeepingTaskDto,
  CreateHousekeepingTaskDto,
  HousekeepingTaskListResponseDto,
  HousekeepingTaskResponseDto,
  ListHousekeepingTasksQueryDto,
} from './dto/housekeeping.dto';

const openStatuses = ['PENDING', 'IN_PROGRESS'] as const;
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
  assignedTo: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { key: true } },
    },
  },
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

@Injectable()
export class HousekeepingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(
    query: ListHousekeepingTasksQueryDto,
  ): Promise<HousekeepingTaskListResponseDto> {
    const where: Prisma.HousekeepingTaskWhereInput = {
      status: query.status,
      priority: query.priority,
      source: query.source,
      accommodationUnitId: query.accommodationUnitId,
      reservationId: query.reservationId,
      accommodationUnit: query.accommodationTypeId
        ? { accommodationTypeId: query.accommodationTypeId }
        : undefined,
      assignedToUserId: query.assignedToUserId,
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
    return this.prisma.$transaction(async (tx) => {
      await this.lockTask(tx, id);
      const before = await this.findTask(tx, id);
      if (
        !openStatuses.includes(before.status as (typeof openStatuses)[number])
      ) {
        throw new ConflictException(
          'Only open housekeeping tasks can be claimed',
        );
      }
      if (before.assignedTo?.id === actor.sub) return this.toResponse(before);
      if (before.assignedTo)
        throw new ConflictException('Housekeeping task is already assigned');
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: { assignedToUserId: actor.sub },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_CLAIMED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: { before: null, after: actor.sub },
          context,
        },
        tx,
      );
      return this.toResponse(after);
    });
  }

  async assign(
    actor: AccessTokenPayload,
    id: string,
    dto: AssignHousekeepingTaskDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockTask(tx, id);
      const before = await this.findTask(tx, id);
      if (
        !openStatuses.includes(before.status as (typeof openStatuses)[number])
      ) {
        throw new ConflictException(
          'Only open housekeeping tasks can be assigned',
        );
      }
      if (dto.assignedToUserId) {
        const user = await tx.user.findFirst({
          where: { id: dto.assignedToUserId, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!user)
          throw new BadRequestException(
            'Assignee must be an active staff user',
          );
      }
      if (before.assignedTo?.id === dto.assignedToUserId)
        return this.toResponse(before);
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: { assignedToUserId: dto.assignedToUserId },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_ASSIGNED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: {
            before: before.assignedTo?.id ?? null,
            after: dto.assignedToUserId,
          },
          context,
        },
        tx,
      );
      return this.toResponse(after);
    });
  }

  async start(
    actor: AccessTokenPayload,
    id: string,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockTask(tx, id);
      const before = await this.findTask(tx, id);
      if (before.status === 'IN_PROGRESS' && this.canOperate(actor, before))
        return this.toResponse(before);
      if (before.status !== 'PENDING')
        throw new ConflictException(
          'Only pending housekeeping tasks can be started',
        );
      this.assertCanOperate(actor, before);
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
    return this.prisma.$transaction(async (tx) => {
      await this.lockTask(tx, id);
      const before = await this.findTask(tx, id);
      if (before.status === 'COMPLETED') return this.toResponse(before);
      if (before.status !== 'IN_PROGRESS')
        throw new ConflictException(
          'Only in-progress housekeeping tasks can be completed',
        );
      this.assertCanOperate(actor, before);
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
    return this.prisma.$transaction(async (tx) => {
      await this.lockTask(tx, id);
      const before = await this.findTask(tx, id);
      if (before.status === 'CANCELLED') return this.toResponse(before);
      if (
        !openStatuses.includes(before.status as (typeof openStatuses)[number])
      ) {
        throw new ConflictException(
          'Only open housekeeping tasks can be cancelled',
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

  private async findTask(
    database: PrismaService | Prisma.TransactionClient,
    id: string,
  ): Promise<TaskRecord> {
    const task = await database.housekeepingTask.findUnique({
      where: { id },
      include: taskInclude,
    });
    if (!task) throw new NotFoundException('Housekeeping task not found');
    return task;
  }

  private canOperate(actor: AccessTokenPayload, task: TaskRecord): boolean {
    return (
      task.assignedTo?.id === actor.sub ||
      actor.permissions.includes('housekeeping:assign')
    );
  }

  private assertCanOperate(actor: AccessTokenPayload, task: TaskRecord): void {
    if (!this.canOperate(actor, task)) {
      throw new ForbiddenException(
        'Claim or receive assignment before operating this task',
      );
    }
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

  private toResponse(task: TaskRecord): HousekeepingTaskResponseDto {
    const user = (value: TaskRecord['assignedTo']) =>
      value
        ? {
            id: value.id,
            firstName: value.firstName,
            lastName: value.lastName,
            role: value.role.key,
          }
        : null;
    return {
      id: task.id,
      source: task.source,
      status: task.status,
      priority: task.priority,
      notes: task.notes,
      cancellationReason: task.cancellationReason,
      accommodationUnit: task.accommodationUnit,
      reservation: task.reservation,
      assignedTo: user(task.assignedTo),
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
