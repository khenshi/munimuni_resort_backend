import { createHash, randomUUID } from 'node:crypto';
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
import {
  inventoryLocationSelect,
  HousekeepingInventoryService,
} from '../housekeeping-inventory/housekeeping-inventory.service';
import type { CreateHousekeepingMaterialMovementDto } from '../housekeeping-inventory/dto/housekeeping-inventory.dto';
import type {
  AssignHousekeepingTaskDto,
  AmendHousekeepingTaskRequirementsDto,
  CancelHousekeepingTaskDto,
  CompleteHousekeepingTaskDto,
  CreateHousekeepingTaskDto,
  HousekeepingAssigneeListQueryDto,
  HousekeepingAssigneeListResponseDto,
  HousekeepingTaskCompletionPreviewResponseDto,
  HousekeepingTaskListResponseDto,
  HousekeepingTaskResponseDto,
  HousekeepingTaskStartPreviewResponseDto,
  HousekeepingRoomInventoryResponseDto,
  ListHousekeepingTasksQueryDto,
  ReplaceHousekeepingTaskMaterialsDto,
  StartHousekeepingTaskDto,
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
  taskType: {
    select: { id: true, code: true, name: true },
  },
  materialRequirements: {
    orderBy: [
      { material: { name: 'asc' as const } },
      { materialId: 'asc' as const },
    ],
    select: {
      quantity: true,
      material: {
        select: {
          id: true,
          sku: true,
          name: true,
          kind: true,
          purpose: true,
          status: true,
          unit: { select: { id: true, code: true, symbol: true } },
        },
      },
    },
  },
  dispositions: {
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    select: {
      id: true,
      sourceAllocationId: true,
      materialId: true,
      type: true,
      quantity: true,
      destinationLocation: true,
      reason: true,
      createdByUserId: true,
      createdAt: true,
    },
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
const previewBalanceSelect = {
  id: true,
  materialId: true,
  quantity: true,
  locationId: true,
  location: { select: inventoryLocationSelect },
  material: {
    select: {
      id: true,
      sku: true,
      name: true,
      kind: true,
      purpose: true,
      status: true,
      unit: { select: { id: true, code: true, symbol: true } },
    },
  },
} satisfies Prisma.HousekeepingMaterialBalanceSelect;
type PreviewBalanceRecord = Prisma.HousekeepingMaterialBalanceGetPayload<{
  select: typeof previewBalanceSelect;
}> & { availableQuantity?: Prisma.Decimal };
type AssigneeRecord = Prisma.StaffProfileGetPayload<{
  select: typeof assigneeSelect;
}>;
type Database = PrismaService | Prisma.TransactionClient;
type TaskOperationAction = 'START' | 'COMPLETE' | 'CANCEL';

export type RoomMaterialCheckoutLineInput = {
  materialId: string;
  usableQuantity: string;
  damagedQuantity: string;
  missingQuantity: string;
  note?: string | null;
};
export type RoomMaterialCheckoutInput = {
  accommodationUnitId: string;
  lines: RoomMaterialCheckoutLineInput[];
};
export type RoomMaterialIssueInput = {
  accommodationUnitId: string;
  lines: Array<{ materialId: string; quantity: string }>;
};

@Injectable()
export class HousekeepingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationPublisherService,
    @Optional() private readonly inventory?: HousekeepingInventoryService,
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
      taskTypeId: query.taskTypeId,
      accommodationUnit: query.accommodationTypeId
        ? { accommodationTypeId: query.accommodationTypeId }
        : undefined,
      AND: conditions.length ? conditions : undefined,
    };
    const [rows, total] = await Promise.all([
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

  async startPreview(
    actor: AccessTokenPayload,
    id: string,
  ): Promise<HousekeepingTaskStartPreviewResponseDto> {
    const task = await this.findTask(this.prisma, id);
    const blockers: Array<{ code: string; message: string }> = [];
    if (task.status !== 'PENDING') {
      blockers.push({
        code: 'TASK_NOT_PENDING',
        message: 'Only pending housekeeping tasks can be started.',
      });
    } else {
      await this.addOperationBlockers(actor, task, blockers);
      const inProgress = await this.prisma.housekeepingTask.findFirst({
        where: {
          id: { not: task.id },
          accommodationUnitId: task.accommodationUnit.id,
          status: 'IN_PROGRESS',
        },
        select: { id: true },
      });
      if (inProgress)
        blockers.push({
          code: 'ROOM_TASK_IN_PROGRESS',
          message:
            'Another housekeeping task is already in progress for this room.',
        });
    }
    const materials = await this.getTaskMaterialAvailability(this.prisma, task);
    if (materials.some((material) => material.shortage !== '0'))
      blockers.push({
        code: 'MATERIAL_SHORTAGE',
        message: 'One or more required materials are insufficient.',
      });
    return {
      taskId: task.id,
      version: task.version,
      status: task.status,
      canStart: blockers.length === 0,
      blockers,
      materials,
    };
  }

  async completionPreview(
    actor: AccessTokenPayload,
    id: string,
  ): Promise<HousekeepingTaskCompletionPreviewResponseDto> {
    const task = await this.findTask(this.prisma, id);
    const blockers: Array<{ code: string; message: string }> = [];
    if (task.status !== 'IN_PROGRESS')
      blockers.push({
        code: 'TASK_NOT_IN_PROGRESS',
        message: 'Only in-progress housekeeping tasks can be completed.',
      });
    else await this.addOperationBlockers(actor, task, blockers);
    const outstanding = await this.findTaskAllocations(this.prisma, task.id);
    return {
      taskId: task.id,
      version: task.version,
      status: task.status,
      canComplete: blockers.length === 0,
      blockers,
      outstandingAllocations: outstanding.map((holding) =>
        this.toPreviewBalance(holding),
      ),
    };
  }

  async roomInventory(
    id: string,
  ): Promise<HousekeepingRoomInventoryResponseDto> {
    const unit = await this.prisma.accommodationUnit.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        accommodationType: { select: { id: true, name: true } },
        accommodationTypeId: true,
      },
    });
    if (!unit) throw new NotFoundException('Accommodation unit not found');
    const [standards, holdings] = await Promise.all([
      this.prisma.accommodationTypeMaterialStandard.findMany({
        where: { accommodationTypeId: unit.accommodationTypeId },
        select: {
          materialId: true,
          quantity: true,
          material: {
            select: {
              id: true,
              sku: true,
              name: true,
              kind: true,
              purpose: true,
              status: true,
              unit: { select: { id: true, code: true, symbol: true } },
            },
          },
        },
      }),
      this.findRoomBalances(this.prisma, unit.id),
    ]);
    const materials = new Map<
      string,
      {
        material: (typeof standards)[number]['material'];
        standard: Prisma.Decimal;
        balances: PreviewBalanceRecord[];
      }
    >();
    const ensure = (material: (typeof standards)[number]['material']) => {
      const existing = materials.get(material.id);
      if (existing) return existing;
      const created = {
        material,
        standard: new Prisma.Decimal(0),
        balances: [],
      };
      materials.set(material.id, created);
      return created;
    };
    for (const standard of standards) {
      ensure(standard.material).standard = standard.quantity;
    }
    for (const holding of holdings) {
      const entry = materials.get(holding.materialId) ?? {
        material: holding.material,
        standard: new Prisma.Decimal(0),
        balances: [],
      };
      entry.balances.push(holding);
      materials.set(holding.materialId, entry);
    }
    return {
      accommodationUnit: {
        id: unit.id,
        code: unit.code,
        name: unit.name,
        status: unit.status,
        accommodationType: unit.accommodationType,
      },
      materials: [...materials.values()]
        .sort(
          (left, right) =>
            left.material.name.localeCompare(right.material.name) ||
            left.material.id.localeCompare(right.material.id),
        )
        .map((entry) => {
          const roomQuantity = entry.balances.reduce(
            (total, holding) => total.add(holding.quantity),
            new Prisma.Decimal(0),
          );
          return {
            material: {
              id: entry.material.id,
              sku: entry.material.sku,
              name: entry.material.name,
              kind: entry.material.kind,
              purpose: entry.material.purpose,
              unit: entry.material.unit,
              isActive: entry.material.status === 'ACTIVE',
            },
            requiredQuantity: entry.standard.toString(),
            currentQuantity: roomQuantity.toString(),
          };
        }),
    };
  }

  async roomMaterialCheckoutPreview(
    database: Database,
    reservationId: string,
    accommodationUnitIds: string[],
  ) {
    const unitIds = [...new Set(accommodationUnitIds)].sort();
    if (!unitIds.length) return { rooms: [], inspectionComplete: true };
    const units = await database.accommodationUnit.findMany({
      where: { id: { in: unitIds } },
      select: { id: true, code: true, name: true, accommodationTypeId: true },
    });
    const standards = await database.accommodationTypeMaterialStandard.findMany(
      {
        where: {
          accommodationTypeId: {
            in: units.map((unit) => unit.accommodationTypeId),
          },
          material: { purpose: 'LINEN' },
        },
        select: {
          accommodationTypeId: true,
          materialId: true,
          quantity: true,
          material: {
            select: {
              id: true,
              sku: true,
              name: true,
              kind: true,
              purpose: true,
              unit: { select: { id: true, code: true, symbol: true } },
            },
          },
        },
        orderBy: [{ material: { name: 'asc' } }, { materialId: 'asc' }],
      },
    );
    const balances = await database.housekeepingMaterialBalance.findMany({
      where: {
        location: { accommodationUnitId: { in: unitIds }, type: 'ROOM' },
        materialId: { in: standards.map((standard) => standard.materialId) },
        quantity: { gt: 0 },
      },
      select: {
        materialId: true,
        quantity: true,
        location: { select: { accommodationUnitId: true } },
      },
    });
    const currentByRoomMaterial = new Map<string, Prisma.Decimal>();
    for (const balance of balances) {
      const key = `${balance.location.accommodationUnitId}:${balance.materialId}`;
      currentByRoomMaterial.set(
        key,
        (currentByRoomMaterial.get(key) ?? new Prisma.Decimal(0)).add(
          balance.quantity,
        ),
      );
    }
    const standardsByType = new Map<string, typeof standards>();
    for (const standard of standards) {
      const list = standardsByType.get(standard.accommodationTypeId) ?? [];
      list.push(standard);
      standardsByType.set(standard.accommodationTypeId, list);
    }
    const rooms = units.map((unit) => ({
      accommodationUnit: { id: unit.id, code: unit.code, name: unit.name },
      materials: (standardsByType.get(unit.accommodationTypeId) ?? []).map(
        (standard) => ({
          material: standard.material,
          requiredQuantity: standard.quantity.toString(),
          currentQuantity: (
            currentByRoomMaterial.get(`${unit.id}:${standard.materialId}`) ??
            new Prisma.Decimal(0)
          ).toString(),
        }),
      ),
    }));
    const inspectedCount =
      await database.reservationRoomMaterialInspection.count({
        where: {
          reservationId,
          accommodationUnitId: { in: unitIds },
        },
      });
    return {
      rooms,
      inspectionComplete:
        rooms.every((room) => room.materials.length === 0) ||
        inspectedCount === rooms.length,
    };
  }

  async roomMaterialCheckInPreview(
    database: Database,
    reservationId: string,
    accommodationUnitIds: string[],
  ) {
    const preview = await this.roomMaterialCheckoutPreview(
      database,
      reservationId,
      accommodationUnitIds,
    );
    const materialIds = [
      ...new Set(
        preview.rooms.flatMap((room) =>
          room.materials.map((material) => material.material.id),
        ),
      ),
    ];
    const availableByMaterial = await this.stockroomAvailableQuantities(
      database,
      materialIds,
    );
    return {
      ...preview,
      rooms: preview.rooms.map((room) => ({
        ...room,
        materials: room.materials.map((item) => ({
          ...item,
          availableQuantity: (
            availableByMaterial.get(item.material.id) ?? new Prisma.Decimal(0)
          ).toString(),
        })),
      })),
    };
  }

  private async stockroomAvailableQuantities(
    database: Database,
    materialIds: string[],
  ): Promise<Map<string, Prisma.Decimal>> {
    const available = new Map<string, Prisma.Decimal>();
    if (!materialIds.length) return available;
    const stockroom = await database.housekeepingInventoryLocation.findUnique({
      where: { key: 'STOCKROOM' },
      select: { id: true },
    });
    if (!stockroom) return available;
    const [balances, allocations] = await Promise.all([
      database.housekeepingMaterialBalance.findMany({
        where: {
          locationId: stockroom.id,
          materialId: { in: materialIds },
          quantity: { gt: 0 },
        },
        select: { materialId: true, quantity: true },
      }),
      database.housekeepingTaskMaterialAllocation.findMany({
        where: {
          locationId: stockroom.id,
          materialId: { in: materialIds },
          quantity: { gt: 0 },
        },
        select: { materialId: true, quantity: true },
      }),
    ]);
    const reservedByMaterial = new Map<string, Prisma.Decimal>();
    for (const allocation of allocations)
      reservedByMaterial.set(
        allocation.materialId,
        (
          reservedByMaterial.get(allocation.materialId) ?? new Prisma.Decimal(0)
        ).add(allocation.quantity),
      );
    for (const balance of balances)
      available.set(
        balance.materialId,
        Prisma.Decimal.max(
          0,
          balance.quantity.sub(
            reservedByMaterial.get(balance.materialId) ?? new Prisma.Decimal(0),
          ),
        ),
      );
    return available;
  }

  async issueRoomMaterialsAtCheckIn(
    tx: Prisma.TransactionClient,
    reservationId: string,
    accommodationUnitIds: string[],
    actor: AccessTokenPayload,
    input: RoomMaterialIssueInput[] | null,
    context: SessionContext,
  ): Promise<void> {
    const preview = await this.roomMaterialCheckInPreview(
      tx,
      reservationId,
      accommodationUnitIds,
    );
    const expectedRooms = preview.rooms.filter((room) => room.materials.length);
    if (!expectedRooms.length) return;
    if (!input) {
      throw new BadRequestException(
        'Provide check-in quantities for every room material',
      );
    }
    const byRoom = new Map(
      input.map((room) => [room.accommodationUnitId, room]),
    );
    if (
      byRoom.size !== input.length ||
      byRoom.size !== expectedRooms.length ||
      expectedRooms.some((room) => !byRoom.has(room.accommodationUnit.id))
    )
      throw new BadRequestException(
        'Provide exactly one check-in material list for every room',
      );
    const pendingMovements: Array<{
      roomId: string;
      lines: Array<{ materialId: string; quantity: string }>;
    }> = [];
    const requestedByMaterial = new Map<string, Prisma.Decimal>();
    const availabilityByMaterial = new Map<
      string,
      { name: string; quantity: Prisma.Decimal }
    >();
    for (const room of preview.rooms) {
      if (!room.materials.length) continue;
      const roomInput = byRoom.get(room.accommodationUnit.id)!;
      const byMaterial = new Map(
        roomInput.lines.map((line) => [line.materialId, line]),
      );
      if (
        byMaterial.size !== roomInput.lines.length ||
        byMaterial.size !== room.materials.length ||
        room.materials.some((item) => !byMaterial.has(item.material.id))
      )
        throw new BadRequestException(
          `Provide exactly one check-in quantity for every material in ${room.accommodationUnit.name}`,
        );
      const lines = room.materials.flatMap((item) => {
        const line = byMaterial.get(item.material.id)!;
        const quantity = new Prisma.Decimal(line.quantity);
        const deficit = Prisma.Decimal.max(
          0,
          new Prisma.Decimal(item.requiredQuantity).sub(item.currentQuantity),
        );
        if (!quantity.isFinite() || quantity.lt(0))
          throw new BadRequestException(
            `Check-in quantity for ${item.material.name} must be non-negative`,
          );
        if (quantity.gt(deficit))
          throw new BadRequestException(
            `Check-in quantity for ${item.material.name} cannot exceed the room shortage of ${deficit.toString()}`,
          );
        if (quantity.gt(item.availableQuantity))
          throw new BadRequestException(
            `Check-in quantity for ${item.material.name} cannot exceed available stock of ${item.availableQuantity}`,
          );
        requestedByMaterial.set(
          item.material.id,
          (
            requestedByMaterial.get(item.material.id) ?? new Prisma.Decimal(0)
          ).add(quantity),
        );
        availabilityByMaterial.set(item.material.id, {
          name: item.material.name,
          quantity: new Prisma.Decimal(item.availableQuantity),
        });
        return quantity.gt(0)
          ? [{ materialId: item.material.id, quantity: quantity.toString() }]
          : [];
      });
      if (lines.length)
        pendingMovements.push({
          roomId: room.accommodationUnit.id,
          lines,
        });
    }
    for (const [materialId, quantity] of requestedByMaterial) {
      const availability = availabilityByMaterial.get(materialId)!;
      if (quantity.gt(availability.quantity))
        throw new BadRequestException(
          `The total check-in quantity for ${availability.name} cannot exceed available stock of ${availability.quantity.toString()}`,
        );
    }
    if (!pendingMovements.length) return;
    if (!this.inventory)
      throw new ConflictException('Inventory is unavailable');
    for (const movement of pendingMovements) {
      await this.inventory.createMovement(
        actor,
        {
          type: 'ISSUE',
          idempotencyKey: randomUUID(),
          reservationId,
          destinationLocationId: (
            await this.inventory.locationFor(tx, 'ROOM', movement.roomId)
          ).id,
          reference: `Reservation ${reservationId} check-in linen issue`,
          reason: 'Issue linen to the occupied room at check-in',
          lines: movement.lines,
        },
        context,
        tx,
        { allocateToTask: false },
      );
    }
  }

  async inspectRoomMaterialsAtCheckout(
    tx: Prisma.TransactionClient,
    reservationId: string,
    accommodationUnitIds: string[],
    actor: AccessTokenPayload,
    inspection: RoomMaterialCheckoutInput[],
    context: SessionContext,
  ): Promise<void> {
    if (!this.inventory)
      throw new ConflictException('Inventory is unavailable');
    const preview = await this.roomMaterialCheckoutPreview(
      tx,
      reservationId,
      accommodationUnitIds,
    );
    if (
      preview.inspectionComplete &&
      preview.rooms.some((room) => room.materials.length)
    )
      throw new ConflictException('Room materials have already been inspected');
    const byRoom = new Map(
      inspection.map((room) => [room.accommodationUnitId, room]),
    );
    if (
      byRoom.size !== inspection.length ||
      byRoom.size !== preview.rooms.length
    )
      throw new BadRequestException(
        'Provide inspection lines for every occupied room',
      );
    for (const room of preview.rooms) {
      const input = byRoom.get(room.accommodationUnit.id);
      if (!input) throw new BadRequestException('Provide every occupied room');
      const byMaterial = new Map(
        input.lines.map((line) => [line.materialId, line]),
      );
      if (
        byMaterial.size !== input.lines.length ||
        byMaterial.size !== room.materials.length
      )
        throw new BadRequestException(
          'Provide exactly one line for every linen material',
        );
      for (const item of room.materials) {
        const line = byMaterial.get(item.material.id);
        if (!line)
          throw new BadRequestException('Provide every linen material');
        const usable = new Prisma.Decimal(line.usableQuantity);
        const damaged = new Prisma.Decimal(line.damagedQuantity);
        const missing = new Prisma.Decimal(line.missingQuantity);
        if (
          usable.add(damaged).add(missing).lt(0) ||
          !usable.add(damaged).add(missing).eq(item.currentQuantity)
        )
          throw new BadRequestException(
            `Inspection quantities for ${item.material.name} must equal current room stock`,
          );
        const roomLocation = await this.inventory.locationFor(
          tx,
          'ROOM',
          room.accommodationUnit.id,
        );
        if (usable.gt(0)) {
          const laundry = await this.inventory.locationFor(tx, 'LAUNDRY');
          await this.inventory.createMovement(
            actor,
            {
              type: 'TRANSFER',
              idempotencyKey: randomUUID(),
              reservationId,
              sourceLocationId: roomLocation.id,
              destinationLocationId: laundry.id,
              reference: `Reservation ${reservationId} checkout linen inspection`,
              reason: 'Transfer usable linen to laundry after checkout',
              lines: [
                { materialId: item.material.id, quantity: usable.toString() },
              ],
            },
            context,
            tx,
            { allocateToTask: false },
          );
        }
        if (damaged.gt(0))
          await this.inventory.createMovement(
            actor,
            {
              type: 'DISPOSE',
              idempotencyKey: randomUUID(),
              reservationId,
              sourceLocationId: roomLocation.id,
              reference: `Reservation ${reservationId} checkout linen inspection`,
              reason: line.note ?? 'Damaged linen identified during checkout',
              lines: [
                { materialId: item.material.id, quantity: damaged.toString() },
              ],
            },
            context,
            tx,
            { allocateToTask: false },
          );
        if (missing.gt(0))
          await this.inventory.createMovement(
            actor,
            {
              type: 'ADJUSTMENT_OUT',
              idempotencyKey: randomUUID(),
              reservationId,
              sourceLocationId: roomLocation.id,
              reference: `Reservation ${reservationId} checkout linen inspection`,
              reason: line.note ?? 'Missing linen identified during checkout',
              lines: [
                { materialId: item.material.id, quantity: missing.toString() },
              ],
            },
            context,
            tx,
            { allocateToTask: false },
          );
      }
      await tx.reservationRoomMaterialInspection.create({
        data: {
          reservationId,
          accommodationUnitId: room.accommodationUnit.id,
          inspectedByUserId: actor.sub,
          lines: {
            create: room.materials.map((item) => {
              const line = byMaterial.get(item.material.id)!;
              return {
                materialId: item.material.id,
                usableQuantity: line.usableQuantity,
                damagedQuantity: line.damagedQuantity,
                missingQuantity: line.missingQuantity,
                note: line.note ?? null,
              };
            }),
          },
        },
      });
    }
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
    return this.prisma.$transaction(async (tx) => {
      const unit = await tx.accommodationUnit.findUnique({
        where: { id: dto.accommodationUnitId },
        select: { id: true, accommodationTypeId: true },
      });
      if (!unit) throw new NotFoundException('Accommodation unit not found');
      await this.lockUnit(tx, unit.id);
      const taskType = dto.taskTypeId
        ? await tx.housekeepingTaskType.findUnique({
            where: { id: dto.taskTypeId },
            select: { id: true, isActive: true },
          })
        : await this.findTaskTypeByCode(tx, 'GENERAL');
      if (!taskType)
        throw new NotFoundException('Housekeeping task type not found');
      if ('isActive' in taskType && !taskType.isActive)
        throw new ConflictException('Housekeeping task type is inactive');
      const task = await tx.housekeepingTask.create({
        data: {
          accommodationUnitId: unit.id,
          source: 'MANUAL',
          taskTypeId: taskType.id,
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
      await this.snapshotTaskMaterials(
        tx,
        task.id,
        unit.accommodationTypeId,
        unit.id,
        taskType.id,
        dto.additionalMaterials ?? [],
      );
      const after = await this.findTask(tx, task.id);
      return this.toResponse(after);
    });
  }

  async replaceMaterials(
    actor: AccessTokenPayload,
    id: string,
    dto: ReplaceHousekeepingTaskMaterialsDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    this.assertUniqueMaterialLines(dto.materials);
    return this.staffSensitiveMutation(id, async (tx) => {
      const before = await this.findTask(tx, id);
      if (before.status !== 'PENDING')
        throw new ConflictException(
          'Only pending housekeeping tasks may have their materials edited',
        );
      await this.assertCanOperate(tx, actor, before);
      await this.replaceTaskMaterialRequirements(tx, id, dto.materials);
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: { version: { increment: 1 } },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_MATERIALS_UPDATED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: {
            before: before.materialRequirements.map((requirement) => ({
              materialId: requirement.material.id,
              quantity: requirement.quantity.toString(),
            })),
            after: dto.materials,
          },
          context,
        },
        tx,
      );
      return this.toResponse(after);
    });
  }

  async amendRequirements(
    actor: AccessTokenPayload,
    id: string,
    dto: AmendHousekeepingTaskRequirementsDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    if (!this.isBroad(actor))
      throw new ForbiddenException(
        'Only an administrator can amend housekeeping task requirements',
      );
    this.assertUniqueMaterialLines(dto.materials);
    return this.staffSensitiveMutation(id, async (tx) => {
      const before = await this.findTask(tx, id);
      if (before.status !== 'PENDING')
        throw new ConflictException(
          'Only pending housekeeping tasks may have their requirements amended',
        );
      this.assertExpectedTaskVersion(before, dto.expectedVersion);
      await this.replaceTaskMaterialRequirements(tx, id, dto.materials);
      const after = await tx.housekeepingTask.update({
        where: { id },
        data: { version: { increment: 1 } },
        include: taskInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_REQUIREMENTS_AMENDED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: id,
          details: {
            before: before.materialRequirements.map((requirement) => ({
              materialId: requirement.material.id,
              quantity: requirement.quantity.toString(),
            })),
            after: dto.materials,
          },
          context,
        },
        tx,
      );
      return this.toResponse(after);
    });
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
        data: { assignedToStaffId: employee.id, version: { increment: 1 } },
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
        data: {
          assignedToStaffId: dto.assignedToStaffId,
          version: { increment: 1 },
        },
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
    dtoOrContext: StartHousekeepingTaskDto | SessionContext = {},
    context: SessionContext = {},
  ): Promise<HousekeepingTaskResponseDto> {
    const { operationContext, operationKey, expectedVersion } =
      this.normalizeStartArguments(dtoOrContext, context);
    const operationFingerprint = this.taskOperationFingerprint(
      'START',
      id,
      actor.sub,
      { expectedVersion },
    );
    try {
      return await this.staffSensitiveMutation(
        id,
        async (tx) => {
          const before = await this.findTask(tx, id);
          if (
            await this.isReplayedTaskOperation(
              tx,
              id,
              actor,
              'START',
              operationKey,
              operationFingerprint,
            )
          )
            return this.toResponse(before);
          this.assertExpectedTaskVersion(before, expectedVersion);
          if (before.status === 'IN_PROGRESS') {
            await this.assertCanOperate(tx, actor, before);
            return this.toResponse(before);
          }
          if (before.status !== 'PENDING')
            throw new ConflictException(
              'Only pending housekeeping tasks can be started',
            );
          await this.assertCanOperate(tx, actor, before);
          await this.issueTaskMaterials(tx, actor, before, operationContext);
          const now = new Date();
          const after = await tx.housekeepingTask.update({
            where: { id },
            data: {
              status: 'IN_PROGRESS',
              version: { increment: 1 },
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
              context: operationContext,
            },
            tx,
          );
          await this.recordTaskOperation(
            tx,
            id,
            actor.sub,
            'START',
            operationKey,
            operationFingerprint,
          );
          return this.toResponse(after);
        },
        operationKey,
      );
    } catch (error) {
      this.throwIfInProgressConflict(error);
      throw error;
    }
  }

  async complete(
    actor: AccessTokenPayload,
    id: string,
    dto: CompleteHousekeepingTaskDto = { dispositions: [] },
    context: SessionContext = {},
  ): Promise<HousekeepingTaskResponseDto> {
    const operationKey = dto.operationKey ?? randomUUID();
    const operationFingerprint = this.taskOperationFingerprint(
      'COMPLETE',
      id,
      actor.sub,
      {
        dispositions: dto.dispositions ?? [],
        expectedVersion: dto.expectedVersion,
      },
    );
    return this.staffSensitiveMutation(
      id,
      async (tx) => {
        const before = await this.findTask(tx, id);
        if (
          await this.isReplayedTaskOperation(
            tx,
            id,
            actor,
            'COMPLETE',
            operationKey,
            operationFingerprint,
          )
        )
          return this.toResponse(before);
        this.assertExpectedTaskVersion(before, dto.expectedVersion);
        if (before.status === 'COMPLETED') return this.toResponse(before);
        if (before.status !== 'IN_PROGRESS')
          throw new ConflictException(
            'Only in-progress housekeeping tasks can be completed',
          );
        await this.assertCanOperate(tx, actor, before);
        await this.settleTaskMaterials(tx, actor, before, dto, context);
        const now = new Date();
        const after = await tx.housekeepingTask.update({
          where: { id },
          data: {
            status: 'COMPLETED',
            version: { increment: 1 },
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
        await this.recordTaskOperation(
          tx,
          id,
          actor.sub,
          'COMPLETE',
          operationKey,
          operationFingerprint,
        );
        return this.toResponse(after);
      },
      operationKey,
    );
  }

  async cancel(
    actor: AccessTokenPayload,
    id: string,
    dto: CancelHousekeepingTaskDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskResponseDto> {
    const operationKey = dto.operationKey ?? randomUUID();
    const operationFingerprint = this.taskOperationFingerprint(
      'CANCEL',
      id,
      actor.sub,
      {
        reason: dto.reason,
        dispositions: dto.dispositions ?? [],
        expectedVersion: dto.expectedVersion,
      },
    );
    return this.staffSensitiveMutation(
      id,
      async (tx) => {
        const before = await this.findTask(tx, id);
        if (
          await this.isReplayedTaskOperation(
            tx,
            id,
            actor,
            'CANCEL',
            operationKey,
            operationFingerprint,
          )
        )
          return this.toResponse(before);
        this.assertExpectedTaskVersion(before, dto.expectedVersion);
        if (before.status === 'CANCELLED') return this.toResponse(before);
        if (
          !openStatuses.includes(before.status as (typeof openStatuses)[number])
        )
          throw new ConflictException(
            'Only open housekeeping tasks can be cancelled',
          );
        await this.lockUnit(tx, before.accommodationUnit.id);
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
        await this.settleTaskMaterials(
          tx,
          actor,
          before,
          { dispositions: dto.dispositions },
          context,
        );
        const now = new Date();
        const after = await tx.housekeepingTask.update({
          where: { id },
          data: {
            status: 'CANCELLED',
            version: { increment: 1 },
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
        await this.recordTaskOperation(
          tx,
          id,
          actor.sub,
          'CANCEL',
          operationKey,
          operationFingerprint,
        );
        return this.toResponse(after);
      },
      operationKey,
    );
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
        where: {
          accommodationUnitId,
          reservationId,
          source: 'CHECKOUT',
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      if (existing) continue;
      const unit = await tx.accommodationUnit.findUnique({
        where: { id: accommodationUnitId },
        select: { id: true, accommodationTypeId: true },
      });
      if (!unit) throw new NotFoundException('Accommodation unit not found');
      const taskType = await this.findTaskTypeByCode(tx, 'POST_CHECKOUT');
      let task: { id: string };
      try {
        task = await tx.housekeepingTask.create({
          data: {
            accommodationUnitId,
            reservationId,
            source: 'CHECKOUT',
            taskTypeId: taskType?.id ?? null,
            priority: 'NORMAL',
            notes: 'Turnover cleaning after checkout',
            createdByUserId: actorUserId,
          },
          select: { id: true },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          continue;
        throw error;
      }
      await this.snapshotTaskMaterials(
        tx,
        task.id,
        unit.accommodationTypeId,
        accommodationUnitId,
        taskType?.id ?? null,
        [],
      );
      await this.audit.record(
        {
          actorUserId,
          action: 'HOUSEKEEPING_TASK_CREATED',
          targetType: 'HOUSEKEEPING_TASK',
          targetId: task.id,
          details: {
            source: 'CHECKOUT',
            reservationId,
            accommodationUnitId,
            taskTypeCode: 'POST_CHECKOUT',
          },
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

  private async addOperationBlockers(
    actor: AccessTokenPayload,
    task: TaskRecord,
    blockers: Array<{ code: string; message: string }>,
  ): Promise<void> {
    const assignee = task.assignedToStaff;
    if (!assignee) {
      blockers.push({
        code: 'TASK_UNASSIGNED',
        message: 'Assign an eligible employee before operating this task.',
      });
      return;
    }
    if (assignee.userId !== actor.sub) {
      if (!this.isSupervisor(actor))
        throw new ForbiddenException(
          'Only the assigned employee or an authorized supervisor can operate this task',
        );
      await this.assertManagedDepartments(
        actor,
        [assignee.departmentId],
        this.prisma,
      );
    }
    if (!this.isEligible(assignee, new Date()))
      blockers.push({
        code: 'ASSIGNEE_INELIGIBLE',
        message:
          'Reassign the task to an eligible employee before operating it.',
      });
  }

  private async getTaskMaterialAvailability(
    database: Database,
    task: TaskRecord,
  ) {
    const issueQuantities = this.getTaskIssueQuantities(database, task);
    const materialIds = issueQuantities.map((item) => item.materialId);
    const records = materialIds.length
      ? await database.housekeepingMaterial.findMany({
          where: { id: { in: materialIds } },
          select: {
            id: true,
            status: true,
            balances: {
              where: { location: { type: 'STOCKROOM' } },
              select: { quantity: true },
            },
          },
        })
      : [];
    const byId = new Map(records.map((record) => [record.id, record]));
    return issueQuantities.map((issue) => {
      const current = byId.get(issue.materialId);
      const requirement = task.materialRequirements.find(
        (item) => item.material.id === issue.materialId,
      )!;
      const available =
        current?.balances.reduce(
          (total, balance) => total.add(balance.quantity),
          new Prisma.Decimal(0),
        ) ?? new Prisma.Decimal(0);
      const required = issue.required;
      return {
        material: {
          id: requirement.material.id,
          sku: requirement.material.sku,
          name: requirement.material.name,
          kind: requirement.material.kind,
          purpose: requirement.material.purpose,
          unit: requirement.material.unit,
          isActive: current?.status === 'ACTIVE',
        },
        required: required.toString(),
        available: available.toString(),
        shortage: issue.issueQuantity.gt(available)
          ? issue.issueQuantity.sub(available).toString()
          : '0',
        issueQuantity: issue.issueQuantity.toString(),
      };
    });
  }

  private getTaskIssueQuantities(database: Database, task: TaskRecord) {
    void database;
    return task.materialRequirements.map((requirement) => ({
      materialId: requirement.material.id,
      required: requirement.quantity,
      issueQuantity: requirement.quantity,
    }));
  }

  private async findRoomBalances(
    database: Database,
    accommodationUnitId: string,
  ): Promise<PreviewBalanceRecord[]> {
    const [balances, allocations] = await Promise.all([
      database.housekeepingMaterialBalance.findMany({
        where: {
          location: { accommodationUnitId, type: 'ROOM' },
          quantity: { gt: 0 },
        },
        select: previewBalanceSelect,
        orderBy: [{ materialId: 'asc' }, { id: 'asc' }],
      }),
      database.housekeepingTaskMaterialAllocation.findMany({
        where: {
          location: { accommodationUnitId, type: 'ROOM' },
          quantity: { gt: 0 },
        },
        select: { materialId: true, locationId: true, quantity: true },
      }),
    ]);
    return balances.map((balance) => {
      const reserved = allocations
        .filter(
          (item) =>
            item.materialId === balance.materialId &&
            item.locationId === balance.locationId,
        )
        .reduce(
          (total, item) => total.add(item.quantity),
          new Prisma.Decimal(0),
        );
      return {
        ...balance,
        availableQuantity: Prisma.Decimal.max(
          0,
          balance.quantity.sub(reserved),
        ),
      };
    });
  }

  private async lockRoomBalances(
    tx: Prisma.TransactionClient,
    accommodationUnitId: string,
  ): Promise<void> {
    // The room advisory lock is acquired by staffSensitiveMutation before task/material locks.
    await this.lockUnit(tx, accommodationUnitId);
  }

  private async findTaskAllocations(
    database: Database,
    taskId: string,
  ): Promise<PreviewBalanceRecord[]> {
    return database.housekeepingTaskMaterialAllocation.findMany({
      where: { housekeepingTaskId: taskId, quantity: { gt: 0 } },
      select: previewBalanceSelect,
      orderBy: [{ materialId: 'asc' }, { id: 'asc' }],
    });
  }

  private toPreviewBalance(balance: PreviewBalanceRecord) {
    return {
      id: balance.id,
      material: {
        id: balance.material.id,
        sku: balance.material.sku,
        name: balance.material.name,
        kind: balance.material.kind,
        purpose: balance.material.purpose,
        unit: balance.material.unit,
        isActive: balance.material.status === 'ACTIVE',
      },
      quantity: balance.quantity.toString(),
      availableQuantity: (
        balance.availableQuantity ?? balance.quantity
      ).toString(),
      location: balance.location,
    };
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
    operationKey?: string,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(20260814)::text AS lock`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(20261001)::text AS lock`;
        if (operationKey)
          await tx.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`housekeeping-task-operation:${operationKey}`}, 0))::text AS lock`,
          );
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
    const rows = await tx.$queryRaw<Array<{ accommodation_unit_id: string }>>(
      Prisma.sql`SELECT accommodation_unit_id FROM housekeeping_tasks WHERE id = ${id}::uuid`,
    );
    for (const row of rows) await this.lockUnit(tx, row.accommodation_unit_id);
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

  private throwIfInProgressConflict(error: unknown): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'Another housekeeping task is already in progress for this room',
      );
    }
  }

  private async findTaskTypeByCode(
    tx: Prisma.TransactionClient,
    code: string,
  ): Promise<{ id: string } | null> {
    const delegate = (
      tx as unknown as {
        housekeepingTaskType?: Prisma.TransactionClient['housekeepingTaskType'];
      }
    ).housekeepingTaskType;
    if (!delegate) return null;
    return delegate.findUnique({ where: { code }, select: { id: true } });
  }

  private async settleTaskMaterials(
    tx: Prisma.TransactionClient,
    actor: AccessTokenPayload,
    task: TaskRecord,
    dto: CompleteHousekeepingTaskDto,
    context: SessionContext,
  ): Promise<void> {
    const outstanding = await this.findTaskAllocations(tx, task.id);
    const dispositions = dto.dispositions ?? [];
    const byId = new Map(
      outstanding.map((allocation) => [allocation.id, allocation]),
    );
    const totals = new Map<string, Prisma.Decimal>();
    for (const item of dispositions) {
      if (!byId.has(item.sourceAllocationId))
        throw new ConflictException(
          'Each disposition must reference an outstanding allocation belonging to this task',
        );
      const quantity = new Prisma.Decimal(item.quantity);
      if (
        !quantity.isFinite() ||
        quantity.lte(0) ||
        quantity.decimalPlaces() > 3
      )
        throw new BadRequestException(
          'Disposition quantity must be positive with at most 3 decimals',
        );
      totals.set(
        item.sourceAllocationId,
        (totals.get(item.sourceAllocationId) ?? new Prisma.Decimal(0)).add(
          quantity,
        ),
      );
      if (item.type === 'TRANSFER' && !item.destinationLocation)
        throw new BadRequestException(
          'Transfers require a laundry or maintenance destination',
        );
      if (item.type !== 'TRANSFER' && item.destinationLocation)
        throw new BadRequestException(
          'Only transfers may specify a destination',
        );
      if (item.type === 'DISPOSE' && !item.reason)
        throw new BadRequestException('Disposal requires a reason');
    }
    for (const allocation of outstanding)
      if (!allocation.quantity.eq(totals.get(allocation.id) ?? 0))
        throw new ConflictException(
          'Split disposition quantities must exactly equal every outstanding task allocation',
        );
    if (!outstanding.length && dispositions.length)
      throw new ConflictException('This task has no outstanding allocations');
    if (outstanding.length && !this.inventory)
      throw new ConflictException('Inventory settlement is unavailable');
    // Lock the full union before nested movements to preserve a consistent material order.
    const ids = [
      ...new Set([...outstanding.map((item) => item.materialId)]),
    ].sort();
    for (const id of ids)
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM housekeeping_materials WHERE id = ${id}::uuid FOR UPDATE`,
      );
    for (const item of dispositions) {
      const allocation = byId.get(item.sourceAllocationId)!;
      const quantity = new Prisma.Decimal(item.quantity);
      let movementId: string | null = null;
      if (item.type === 'KEEP_IN_ROOM') {
        if (
          allocation.location.type !== 'ROOM' ||
          allocation.location.accommodationUnitId !== task.accommodationUnit.id
        )
          throw new BadRequestException(
            'Only materials in the task room can be kept there',
          );
        await tx.housekeepingTaskMaterialAllocation.update({
          where: { id: allocation.id },
          data: { quantity: { decrement: quantity } },
        });
      } else {
        const destination =
          item.type === 'TRANSFER'
            ? await this.inventory!.locationFor(tx, item.destinationLocation!)
            : null;
        const movement = await this.inventory!.createMovement(
          actor,
          {
            type: item.type,
            idempotencyKey: randomUUID(),
            housekeepingTaskId: task.id,
            sourceLocationId: allocation.locationId,
            ...(destination ? { destinationLocationId: destination.id } : {}),
            reference: `Disposition for task ${task.id}`,
            reason: item.reason ?? null,
            lines: [
              { materialId: allocation.materialId, quantity: item.quantity },
            ],
          },
          context,
          tx,
          { allocateToTask: false, sourceAllocationId: allocation.id },
        );
        movementId = movement.id;
      }
      await tx.housekeepingTaskDisposition.create({
        data: {
          housekeepingTaskId: task.id,
          sourceAllocationId: allocation.id,
          materialId: allocation.materialId,
          type: item.type,
          quantity,
          destinationLocation: item.destinationLocation ?? null,
          reason: item.reason ?? null,
          createdByUserId: actor.sub,
          movementId,
        },
      });
    }
  }

  private async snapshotTaskMaterials(
    tx: Prisma.TransactionClient,
    taskId: string,
    accommodationTypeId: string,
    accommodationUnitId: string,
    taskTypeId: string | null,
    additionalMaterials: ReadonlyArray<{
      materialId: string;
      quantity: string;
    }>,
  ): Promise<void> {
    void accommodationUnitId;
    this.assertUniqueMaterialLines(additionalMaterials);
    const requirements = new Map<string, Prisma.Decimal>();
    const add = (materialId: string, quantity: Prisma.Decimal | string) => {
      const current = requirements.get(materialId) ?? new Prisma.Decimal(0);
      requirements.set(materialId, current.add(quantity));
    };

    let includeRoomMaterials = false;
    if (taskTypeId) {
      const taskType = await tx.housekeepingTaskType.findUnique({
        where: { id: taskTypeId },
        select: { id: true, isActive: true, includeRoomMaterials: true },
      });
      if (!taskType)
        throw new NotFoundException('Housekeeping task type not found');
      if (!taskType.isActive)
        throw new ConflictException('Housekeeping task type is inactive');
      includeRoomMaterials = taskType.includeRoomMaterials;
      const templates = await tx.housekeepingTaskTypeMaterial.findMany({
        where: { taskTypeId },
        select: { materialId: true, quantity: true },
      });
      for (const template of templates)
        add(template.materialId, template.quantity);

      if (includeRoomMaterials) {
        const standards = await tx.accommodationTypeMaterialStandard.findMany({
          where: { accommodationTypeId },
          select: { materialId: true, quantity: true },
        });
        for (const standard of standards)
          add(standard.materialId, standard.quantity);
      }
    }

    const additionalIds = additionalMaterials.map((item) => item.materialId);
    if (additionalIds.length) {
      const additionalRecords = await tx.housekeepingMaterial.findMany({
        where: { id: { in: additionalIds } },
        select: { id: true, status: true },
      });
      if (additionalRecords.length !== additionalIds.length)
        throw new NotFoundException(
          'One or more additional housekeeping materials not found',
        );
      const inactive = additionalRecords.find(
        (material) => material.status !== 'ACTIVE',
      );
      if (inactive)
        throw new ConflictException(
          'Additional housekeeping material is inactive',
        );
      for (const item of additionalMaterials)
        add(item.materialId, item.quantity);
    }

    if (requirements.size)
      await tx.housekeepingTaskMaterialRequirement.createMany({
        data: [...requirements.entries()].map(([materialId, quantity]) => ({
          taskId,
          materialId,
          quantity,
        })),
      });
  }

  private async replaceTaskMaterialRequirements(
    tx: Prisma.TransactionClient,
    taskId: string,
    materials: ReadonlyArray<{ materialId: string; quantity: string }>,
  ): Promise<void> {
    const materialIds = materials.map((item) => item.materialId);
    if (materialIds.length) {
      const records = await tx.housekeepingMaterial.findMany({
        where: { id: { in: materialIds }, status: 'ACTIVE' },
        select: { id: true },
      });
      if (records.length !== materialIds.length)
        throw new NotFoundException(
          'One or more active housekeeping materials not found',
        );
    }
    await tx.housekeepingTaskMaterialRequirement.deleteMany({
      where: { taskId },
    });
    if (materials.length) {
      await tx.housekeepingTaskMaterialRequirement.createMany({
        data: materials.map((item) => ({
          taskId,
          materialId: item.materialId,
          quantity: item.quantity,
        })),
      });
    }
  }

  private async assertTaskMaterialsAvailable(
    tx: Prisma.TransactionClient,
    task: TaskRecord,
  ): Promise<Array<{ materialId: string; quantity: string }>> {
    await this.lockRoomBalances(tx, task.accommodationUnit.id);
    const issueQuantities = this.getTaskIssueQuantities(tx, task);
    const materialIds = issueQuantities
      .filter((item) => item.issueQuantity.gt(0))
      .map((item) => item.materialId);
    for (const materialId of [...new Set(materialIds)].sort()) {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM housekeeping_materials WHERE id = ${materialId}::uuid FOR UPDATE`,
      );
    }
    const materials = await tx.housekeepingMaterial.findMany({
      where: { id: { in: materialIds } },
      select: {
        id: true,
        sku: true,
        name: true,
        status: true,
        balances: {
          where: { location: { type: 'STOCKROOM' } },
          select: { quantity: true },
        },
        unit: { select: { code: true, symbol: true } },
      },
    });
    const byId = new Map(materials.map((material) => [material.id, material]));
    for (const issue of issueQuantities) {
      if (!issue.issueQuantity.gt(0)) continue;
      const material = byId.get(issue.materialId);
      if (!material)
        throw new NotFoundException('Task requirement material not found');
      if (material.status !== 'ACTIVE')
        throw new ConflictException(`Material ${material.sku} is inactive`);
    }
    const shortages = issueQuantities.flatMap((issue) => {
      if (!issue.issueQuantity.gt(0)) return [];
      const material = byId.get(issue.materialId)!;
      const onHand = material.balances.reduce(
        (total, balance) => total.add(balance.quantity),
        new Prisma.Decimal(0),
      );
      return onHand.lt(issue.issueQuantity)
        ? [
            {
              materialId: material.id,
              sku: material.sku,
              name: material.name,
              required: issue.issueQuantity.toString(),
              available: onHand.toString(),
              shortage: issue.issueQuantity.sub(onHand).toString(),
              unit: material.unit,
            },
          ]
        : [];
    });
    if (shortages.length) {
      throw new ConflictException({
        statusCode: 409,
        code: 'HOUSEKEEPING_TASK_MATERIAL_SHORTAGE',
        message:
          'The task cannot start because some required materials are insufficient.',
        shortages,
      });
    }
    return issueQuantities
      .filter((issue) => issue.issueQuantity.gt(0))
      .map((issue) => ({
        materialId: issue.materialId,
        quantity: issue.issueQuantity.toString(),
      }));
  }

  private assertUniqueMaterialLines(
    materials: ReadonlyArray<{ materialId: string }>,
  ): void {
    if (
      new Set(materials.map((item) => item.materialId)).size !==
      materials.length
    )
      throw new BadRequestException('Each material may appear only once');
  }

  private async issueTaskMaterials(
    tx: Prisma.TransactionClient,
    actor: AccessTokenPayload,
    task: TaskRecord,
    context: SessionContext,
  ): Promise<void> {
    if (!this.inventory || !task.materialRequirements.length) return;
    const issueLines = await this.assertTaskMaterialsAvailable(tx, task);
    if (!issueLines.length) return;
    const movement: CreateHousekeepingMaterialMovementDto = {
      type: 'ISSUE',
      idempotencyKey: randomUUID(),
      housekeepingTaskId: task.id,
      destinationLocationId: (
        await this.inventory.locationFor(tx, 'ROOM', task.accommodationUnit.id)
      ).id,
      reference: `Housekeeping task ${task.id}`,
      reason: null,
      lines: issueLines,
    };
    await this.inventory.createMovement(actor, movement, context, tx);
  }

  private normalizeStartArguments(
    dtoOrContext: StartHousekeepingTaskDto | SessionContext,
    context: SessionContext,
  ): {
    operationContext: SessionContext;
    operationKey: string;
    expectedVersion?: number;
  } {
    if ('operationKey' in dtoOrContext || 'expectedVersion' in dtoOrContext) {
      return {
        operationContext: context,
        operationKey: dtoOrContext.operationKey ?? randomUUID(),
        expectedVersion: dtoOrContext.expectedVersion,
      };
    }
    return {
      operationContext: dtoOrContext as SessionContext,
      operationKey: randomUUID(),
    };
  }

  private assertExpectedTaskVersion(
    task: TaskRecord,
    expectedVersion?: number,
  ): void {
    if (expectedVersion === undefined || task.version === expectedVersion)
      return;
    throw new ConflictException({
      statusCode: 409,
      code: 'HOUSEKEEPING_TASK_STALE_VERSION',
      message: 'The task changed after this preview; refresh it and retry.',
      expectedVersion,
      currentVersion: task.version,
    });
  }

  private taskOperationFingerprint(
    action: TaskOperationAction,
    taskId: string,
    actorUserId: string,
    details: object,
  ): string {
    return createHash('sha256')
      .update(JSON.stringify({ action, taskId, actorUserId, details }))
      .digest('hex');
  }

  private async isReplayedTaskOperation(
    tx: Prisma.TransactionClient,
    taskId: string,
    actor: AccessTokenPayload,
    action: TaskOperationAction,
    operationKey: string,
    intentFingerprint: string,
  ): Promise<boolean> {
    const existing = await tx.housekeepingTaskOperation.findUnique({
      where: { operationKey },
      select: {
        taskId: true,
        action: true,
        actorUserId: true,
        intentFingerprint: true,
      },
    });
    if (!existing) return false;
    if (
      existing.taskId !== taskId ||
      existing.action !== action ||
      existing.actorUserId !== actor.sub ||
      existing.intentFingerprint !== intentFingerprint
    )
      throw new ConflictException(
        'Operation key was used with different housekeeping task details',
      );
    return true;
  }

  private async recordTaskOperation(
    tx: Prisma.TransactionClient,
    taskId: string,
    actorUserId: string,
    action: TaskOperationAction,
    operationKey: string,
    intentFingerprint: string,
  ): Promise<void> {
    await tx.housekeepingTaskOperation.create({
      data: {
        taskId,
        actorUserId,
        action,
        operationKey,
        intentFingerprint,
      },
    });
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
      version: task.version,
      source: task.source,
      status: task.status,
      priority: task.priority,
      taskType: task.taskType,
      materials: (task.materialRequirements ?? []).map((requirement) => ({
        material: {
          id: requirement.material.id,
          sku: requirement.material.sku,
          name: requirement.material.name,
          kind: requirement.material.kind,
          purpose: requirement.material.purpose,
          unit: requirement.material.unit,
          isActive: requirement.material.status === 'ACTIVE',
        },
        quantity: requirement.quantity.toString(),
      })),
      dispositions: (task.dispositions ?? []).map((disposition) => ({
        id: disposition.id,
        sourceAllocationId: disposition.sourceAllocationId,
        materialId: disposition.materialId,
        type: disposition.type,
        quantity: disposition.quantity.toString(),
        destinationLocation: disposition.destinationLocation,
        reason: disposition.reason,
        createdByUserId: disposition.createdByUserId,
        createdAt: disposition.createdAt.toISOString(),
      })),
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
