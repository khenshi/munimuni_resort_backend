import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import { invalidatePasswordRecovery } from '../auth/services/account-security';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  StaffProfile,
  StaffDuty,
  StaffAttendance,
  StaffLeave,
  AttendanceCorrection,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { AccessTokenPayload } from '../auth/auth.types';
import * as D from './dto/hris.dto';
import { dateOnly, manilaDate, nextDate, metrics } from './hris.rules';

type DB = Prisma.TransactionClient;
type Catalog = 'departments' | 'job-titles';
type CatalogRecord = { id: string; name: string; active: boolean };
type DepartmentCatalogRecord = CatalogRecord & { housekeepingEnabled: boolean };
const broadRoles = ['SUPERADMIN', 'ADMIN', 'HR'];
const DEFAULT_ATTENDANCE_REASON = 'Attendance recorded';
const DEFAULT_APPROVED_REASON = 'Approved';
const DEFAULT_WITHDRAWN_REASON = 'Withdrawn';
const asJson = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

@Injectable()
export class HrisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}
  private broad(actor: AccessTokenPayload) {
    return broadRoles.includes(actor.role);
  }
  private permission(actor: AccessTokenPayload, key: string) {
    if (!actor.permissions.includes(key))
      throw new ForbiddenException('Insufficient HRIS permissions');
  }
  private personnel(actor: AccessTokenPayload) {
    this.permission(actor, 'staff:manage');
    if (!this.broad(actor))
      throw new ForbiddenException(
        'Personnel administration requires HR or an administrator',
      );
  }
  private async mutate<T>(operation: (tx: DB) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          // Same lifecycle lock as UsersService, followed by a resort-wide HRIS write lock.
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(20260814)::text`;
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(20261001)::text`;
          return operation(tx);
        },
        { maxWait: 10000, timeout: 20000 },
      );
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2004', 'P2034'].includes(error.code)
      )
        throw new ConflictException('Duplicate or conflicting HRIS operation');
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      )
        throw new BadRequestException('Referenced HRIS record does not exist');
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      )
        throw new NotFoundException('HRIS record not found');
      throw error;
    }
  }
  private async log(
    tx: DB,
    actor: AccessTokenPayload,
    id: string,
    operation: string,
    version?: number,
    reason?: string,
  ) {
    await this.audit.record(
      {
        actorUserId: actor.sub,
        action: 'HRIS_CHANGED',
        targetType: 'HRIS',
        targetId: id,
        details: {
          operation,
          ...(version === undefined ? {} : { version }),
          ...(reason === undefined ? {} : { reason }),
        },
      },
      tx,
    );
  }
  private version(actual: number, expected: number) {
    if (actual !== expected)
      throw new ConflictException('Stale revision; reload the record');
  }
  private adminAutoApproval(actor: AccessTokenPayload, requestedBy: string) {
    return (
      (actor.role === 'ADMIN' || actor.role === 'SUPERADMIN') &&
      actor.sub === requestedBy
    );
  }
  private async departmentAccess(
    tx: DB,
    actor: AccessTokenPayload,
    id: string,
  ) {
    if (this.broad(actor)) return;
    if (
      actor.role !== 'MANAGER' ||
      !(await tx.departmentManager.findUnique({
        where: { departmentId_userId: { departmentId: id, userId: actor.sub } },
      }))
    )
      throw new NotFoundException('Department not found or outside your team');
  }
  private async staff(
    tx: DB,
    actor: AccessTokenPayload,
    id: string,
    self = false,
  ) {
    const staff = await tx.staffProfile.findUnique({ where: { id } });
    if (!staff) throw new NotFoundException('Staff profile not found');
    if (!(self && staff.userId === actor.sub))
      await this.departmentAccess(tx, actor, staff.departmentId);
    return staff;
  }
  async me(actor: AccessTokenPayload) {
    const s = await this.prisma.staffProfile.findUnique({
      where: { userId: actor.sub },
    });
    if (!s) throw new NotFoundException('No linked staff profile');
    return this.staffResponse(s, actor);
  }
  private async own(tx: DB, actor: AccessTokenPayload) {
    const s = await tx.staffProfile.findUnique({
      where: { userId: actor.sub },
    });
    if (!s) throw new NotFoundException('No linked staff profile');
    return s;
  }
  private staffResponse(
    s: StaffProfile,
    actor: AccessTokenPayload,
  ): D.StaffResponseDto {
    const {
      email,
      phone,
      emergencyContactName,
      emergencyContactPhone,
      ...operational
    } = s;
    return {
      ...operational,
      employmentType: D.employmentTypeSchema.parse(s.employmentType),
      status: s.status as D.StaffResponseDto['status'],
      startDate: dateOnly(s.startDate),
      endDate: s.endDate ? dateOnly(s.endDate) : null,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      ...(this.broad(actor) || s.userId === actor.sub
        ? { email, phone, emergencyContactName, emergencyContactPhone }
        : {}),
    };
  }
  private async staffHistory(
    tx: DB,
    actor: AccessTokenPayload,
    s: StaffProfile,
    reason: string,
  ) {
    await tx.staffHistory.create({
      data: {
        staffId: s.id,
        version: s.version,
        actorId: actor.sub,
        reason,
        snapshot: asJson(s),
      },
    });
    await this.log(tx, actor, s.id, 'STAFF_REVISION', s.version);
  }
  private async catalogsValid(
    tx: DB,
    departmentId: string,
    jobTitleId: string,
  ) {
    const department = await tx.staffDepartment.findUnique({
      where: { id: departmentId },
    });
    const title = await tx.staffJobTitle.findUnique({
      where: { id: jobTitleId },
    });
    if (!department?.active || !title?.active)
      throw new BadRequestException('Department and job title must be active');
  }
  async userOptions(actor: AccessTokenPayload, q: D.UserOptionsQueryDto) {
    this.personnel(actor);
    const where: Prisma.UserWhereInput = {
      ...(actor.role === 'SUPERADMIN'
        ? {}
        : { role: { key: { not: 'SUPERADMIN' } } }),
      ...(q.search
        ? {
            OR: [
              { firstName: { contains: q.search, mode: 'insensitive' } },
              { lastName: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          status: true,
          role: { select: { key: true } },
          staffProfile: { select: { id: true } },
        },
        orderBy: { email: 'asc' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      data: users.map((u) => ({
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        status: u.status,
        role: u.role.key,
        staffId: u.staffProfile?.id ?? null,
      })),
      pagination: {
        page: q.page,
        limit: q.limit,
        total,
        totalPages: Math.ceil(total / q.limit),
      },
    };
  }
  async createStaff(actor: AccessTokenPayload, dto: D.CreateStaffDto) {
    this.personnel(actor);
    return this.mutate(async (tx) => {
      await this.catalogsValid(tx, dto.departmentId, dto.jobTitleId);
      const s = await tx.staffProfile.create({
        data: { ...dto, startDate: new Date(dto.startDate) },
      });
      await this.staffHistory(tx, actor, s, 'Profile created');
      return this.staffResponse(s, actor);
    });
  }
  async updateStaff(
    actor: AccessTokenPayload,
    id: string,
    dto: D.UpdateStaffDto,
  ) {
    this.personnel(actor);
    return this.mutate(async (tx) => {
      const s = await this.staff(tx, actor, id);
      this.version(s.version, dto.version);
      const { version, reason, ...data } = dto;
      await this.catalogsValid(
        tx,
        data.departmentId ?? s.departmentId,
        data.jobTitleId ?? s.jobTitleId,
      );
      if (
        data.departmentId &&
        data.departmentId !== s.departmentId &&
        (await tx.staffDuty.count({
          where: {
            staffId: id,
            released: false,
            date: { gte: new Date(manilaDate(new Date())) },
          },
        }))
      )
        throw new ConflictException(
          'Release current and future roster entries before changing department',
        );
      if (
        data.startDate &&
        (await tx.staffDuty.count({
          where: {
            staffId: id,
            date: { lt: new Date(data.startDate) },
            released: false,
          },
        }))
      )
        throw new ConflictException(
          'Start date would invalidate published duties',
        );
      if (data.startDate && s.endDate && new Date(data.startDate) > s.endDate)
        throw new BadRequestException('Start date is after employment end');
      const updated = await tx.staffProfile.update({
        where: { id },
        data: {
          ...data,
          startDate: data.startDate ? new Date(data.startDate) : undefined,
          version: version + 1,
        },
      });
      await this.staffHistory(tx, actor, updated, reason);
      return this.staffResponse(updated, actor);
    });
  }
  async getStaff(actor: AccessTokenPayload, id: string) {
    this.permission(actor, 'staff:read');
    return this.staffResponse(await this.staff(this.prisma, actor, id), actor);
  }
  async listStaff(actor: AccessTokenPayload, q: D.StaffQueryDto) {
    this.permission(actor, 'staff:read');
    const scope = await this.departmentScope(actor, q.departmentId);
    const where: Prisma.StaffProfileWhereInput = {
      departmentId: scope,
      status: q.status,
      ...(q.search
        ? {
            OR: ['employeeNumber', 'firstName', 'lastName'].map((field) => ({
              [field]: { contains: q.search, mode: 'insensitive' },
            })),
          }
        : {}),
    };
    const [staff, total] = await this.prisma.$transaction([
      this.prisma.staffProfile.findMany({
        where,
        orderBy: { employeeNumber: 'asc' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      this.prisma.staffProfile.count({ where }),
    ]);
    return {
      data: staff.map((s) => this.staffResponse(s, actor)),
      pagination: {
        page: q.page,
        limit: q.limit,
        total,
        totalPages: Math.ceil(total / q.limit),
      },
    };
  }
  private async departmentScope(
    actor: AccessTokenPayload,
    id?: string,
  ): Promise<Prisma.StringFilter | string | undefined> {
    if (id) {
      await this.departmentAccess(this.prisma, actor, id);
      return id;
    }
    if (this.broad(actor)) return undefined;
    if (actor.role !== 'MANAGER')
      throw new ForbiddenException('Team access required');
    const managed = await this.prisma.departmentManager.findMany({
      where: { userId: actor.sub },
    });
    return { in: managed.map((m) => m.departmentId) };
  }
  async link(actor: AccessTokenPayload, id: string, dto: D.LinkStaffDto) {
    this.personnel(actor);
    return this.mutate(async (tx) => {
      const s = await this.staff(tx, actor, id);
      this.version(s.version, dto.version);
      if (s.status !== 'ACTIVE' && dto.userId)
        throw new ConflictException('Cannot link an ended employee');
      if (dto.userId) {
        const u = await tx.user.findUnique({
          where: { id: dto.userId },
          include: { role: true },
        });
        if (!u) throw new NotFoundException('User not found');
        if (u.role.key === 'SUPERADMIN' && actor.role !== 'SUPERADMIN')
          throw new ForbiddenException('Only superadmin can link a superadmin');
      }
      if (s.userId) {
        const old = await tx.user.findUnique({
          where: { id: s.userId },
          include: { role: true },
        });
        if (old?.role.key === 'SUPERADMIN' && actor.role !== 'SUPERADMIN')
          throw new ForbiddenException(
            'Only superadmin can unlink a superadmin',
          );
      }
      const updated = await tx.staffProfile.update({
        where: { id },
        data: { userId: dto.userId, version: { increment: 1 } },
      });
      await this.staffHistory(tx, actor, updated, dto.reason);
      return this.staffResponse(updated, actor);
    });
  }
  async employment(
    actor: AccessTokenPayload,
    id: string,
    dto: D.EmploymentDto,
  ) {
    this.personnel(actor);
    return this.mutate(async (tx) => {
      const s = await this.staff(tx, actor, id);
      this.version(s.version, dto.version);
      if (
        dto.endDate &&
        (dto.endDate < dateOnly(s.startDate) ||
          dto.endDate > manilaDate(new Date()))
      )
        throw new BadRequestException(
          'Employment end must be between start and today',
        );
      if (dto.status === 'ENDED' && s.userId) {
        const u = await tx.user.findUniqueOrThrow({
          where: { id: s.userId },
          include: { role: true },
        });
        if (u.role.key === 'SUPERADMIN' && actor.role !== 'SUPERADMIN')
          throw new ForbiddenException(
            'Only superadmin can terminate a superadmin',
          );
        if (
          u.role.key === 'SUPERADMIN' &&
          u.status === 'ACTIVE' &&
          (await tx.user.count({
            where: { status: 'ACTIVE', role: { key: 'SUPERADMIN' } },
          })) <= 1
        )
          throw new ConflictException(
            'The final active superadmin must remain active',
          );
        await tx.user.update({
          where: { id: u.id },
          data: { status: 'SUSPENDED' },
        });
        await invalidatePasswordRecovery(tx, u.id);
        await tx.authSession.updateMany({
          where: { userId: u.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await this.log(tx, actor, u.id, 'OFFBOARD_ACCOUNT_SUSPENDED');
      }
      if (dto.status === 'ENDED') {
        const future = await tx.staffDuty.findMany({
          where: {
            staffId: id,
            date: { gt: new Date(dto.endDate!) },
            released: false,
          },
          include: { attendance: true },
        });
        if (
          future.some((d) => d.attendance && d.attendance.outcome !== 'EXCUSED')
        )
          throw new ConflictException(
            'Attendance after the end date must be reconciled before ending employment',
          );
        await tx.staffDuty.updateMany({
          where: { id: { in: future.map((d) => d.id) } },
          data: { released: true },
        });
      }
      const updated = await tx.staffProfile.update({
        where: { id },
        data: {
          status: dto.status,
          endDate: dto.endDate ? new Date(dto.endDate) : null,
          version: { increment: 1 },
        },
      });
      await this.staffHistory(tx, actor, updated, dto.reason);
      return this.staffResponse(updated, actor);
    });
  }
  async history(actor: AccessTokenPayload, id: string) {
    this.personnel(actor);
    await this.staff(this.prisma, actor, id);
    return (
      await this.prisma.staffHistory.findMany({
        where: { staffId: id },
        orderBy: { version: 'asc' },
        include: {
          actor: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
      })
    ).map((h) => ({
      ...h,
      snapshot: D.HistoryDto.schema.element.shape.snapshot.parse(h.snapshot),
      createdAt: h.createdAt.toISOString(),
    }));
  }
  async catalogList(
    actor: AccessTokenPayload,
    kind: 'departments',
  ): Promise<DepartmentCatalogRecord[]>;
  async catalogList(
    actor: AccessTokenPayload,
    kind: 'job-titles',
  ): Promise<CatalogRecord[]>;
  async catalogList(actor: AccessTokenPayload, kind: Catalog) {
    if (!this.broad(actor) && actor.role !== 'MANAGER')
      await this.own(this.prisma, actor);
    if (kind === 'departments') {
      const scope = this.broad(actor)
        ? undefined
        : actor.role === 'MANAGER'
          ? await this.departmentScope(actor)
          : (await this.own(this.prisma, actor)).departmentId;
      return this.prisma.staffDepartment.findMany({
        where: { id: scope },
        orderBy: { name: 'asc' },
      });
    }
    return this.prisma.staffJobTitle.findMany({ orderBy: { name: 'asc' } });
  }
  async catalogSave(
    actor: AccessTokenPayload,
    kind: 'departments',
    dto: D.DepartmentDto,
    id?: string,
  ): Promise<DepartmentCatalogRecord>;
  async catalogSave(
    actor: AccessTokenPayload,
    kind: 'job-titles',
    dto: D.CatalogDto,
    id?: string,
  ): Promise<CatalogRecord>;
  async catalogSave(
    actor: AccessTokenPayload,
    kind: Catalog,
    dto: D.CatalogDto | D.DepartmentDto,
    id?: string,
  ) {
    this.personnel(actor);
    return this.mutate(async (tx) => {
      let result;
      if (kind === 'departments') {
        const data = {
          name: dto.name,
          active: dto.active,
          housekeepingEnabled:
            'housekeepingEnabled' in dto ? dto.housekeepingEnabled : false,
        };
        result = id
          ? await tx.staffDepartment.update({ where: { id }, data })
          : await tx.staffDepartment.create({ data });
      } else if (kind === 'job-titles') {
        const data = { name: dto.name, active: dto.active };
        result = id
          ? await tx.staffJobTitle.update({ where: { id }, data })
          : await tx.staffJobTitle.create({ data });
      }
      if (!result) throw new BadRequestException('Unsupported catalog');
      await this.log(tx, actor, result.id, `CATALOG_${kind}`);
      return result;
    });
  }
  async managers(actor: AccessTokenPayload, id: string) {
    this.personnel(actor);
    return this.prisma.departmentManager.findMany({
      where: { departmentId: id },
    });
  }
  async manager(actor: AccessTokenPayload, id: string, dto: D.ManagerDto) {
    this.personnel(actor);
    return this.mutate(async (tx) => {
      await tx.staffDepartment.findUniqueOrThrow({ where: { id } });
      const user = await tx.user.findUnique({
        where: { id: dto.userId },
        include: { role: true },
      });
      if (
        dto.assigned &&
        (!user || user.role.key !== 'MANAGER' || user.status !== 'ACTIVE')
      )
        throw new BadRequestException('Assign an active manager account');
      if (dto.assigned)
        await tx.departmentManager.upsert({
          where: {
            departmentId_userId: { departmentId: id, userId: dto.userId },
          },
          create: { departmentId: id, userId: dto.userId },
          update: {},
        });
      else
        await tx.departmentManager.deleteMany({
          where: { departmentId: id, userId: dto.userId },
        });
      await this.log(
        tx,
        actor,
        id,
        dto.assigned ? 'MANAGER_ASSIGNED' : 'MANAGER_UNASSIGNED',
      );
      return tx.departmentManager.findMany({ where: { departmentId: id } });
    });
  }
  async templates(actor: AccessTokenPayload) {
    this.permission(actor, 'hris:read');
    return this.prisma.shiftTemplate.findMany({ orderBy: { name: 'asc' } });
  }
  async template(actor: AccessTokenPayload, dto: D.TemplateDto, id?: string) {
    this.personnel(actor);
    return this.mutate(async (tx) => {
      const result = id
        ? await tx.shiftTemplate.update({ where: { id }, data: dto })
        : await tx.shiftTemplate.create({ data: dto });
      await this.log(tx, actor, result.id, 'SHIFT_TEMPLATE_SAVED');
      return result;
    });
  }
  private rosterResponse(r: {
    id: string;
    departmentId: string;
    weekStart: Date;
    version: number;
    publishedVersion: number;
    draft: Prisma.JsonValue;
  }) {
    return {
      ...r,
      weekStart: dateOnly(r.weekStart),
      draft: D.rosterEntriesSchema.parse(r.draft),
    };
  }
  async rosterList(actor: AccessTokenPayload, q: D.RangeQueryDto) {
    this.permission(actor, 'hris:read');
    const departmentId = await this.departmentScope(actor, q.departmentId);
    return (
      await this.prisma.dutyRoster.findMany({
        where: {
          departmentId,
          weekStart: {
            gte: new Date(nextDate(q.from, -6)),
            lte: new Date(q.to),
          },
        },
        orderBy: { weekStart: 'asc' },
      })
    ).map((r) => this.rosterResponse(r));
  }
  async roster(actor: AccessTokenPayload, id: string) {
    this.permission(actor, 'hris:read');
    const r = await this.prisma.dutyRoster.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Roster not found');
    await this.departmentAccess(this.prisma, actor, r.departmentId);
    return this.rosterResponse(r);
  }
  async saveRoster(actor: AccessTokenPayload, dto: D.RosterDto) {
    this.permission(actor, 'hris:schedule');
    return this.mutate(async (tx) => {
      await this.departmentAccess(tx, actor, dto.departmentId);
      if (new Date(dto.weekStart).getUTCDay() !== 1)
        throw new BadRequestException('Week starts on Monday');
      const dept = await tx.staffDepartment.findUnique({
        where: { id: dto.departmentId },
      });
      if (!dept?.active)
        throw new BadRequestException('Department is inactive');
      const unique = new Set<string>();
      for (const entry of dto.entries) {
        if (
          entry.date < dto.weekStart ||
          entry.date > nextDate(dto.weekStart, 6)
        )
          throw new BadRequestException('Duty must be within roster week');
        const key = entry.staffId + entry.date;
        if (unique.has(key))
          throw new BadRequestException('Duplicate staff duty date');
        unique.add(key);
        const s = await this.staff(tx, actor, entry.staffId);
        if (s.departmentId !== dto.departmentId)
          throw new BadRequestException('Staff belongs to another department');
        if (entry.kind === 'SHIFT') {
          if (manilaDate(new Date(entry.startsAt)) !== entry.date)
            throw new BadRequestException(
              'Duty date must match Manila start date',
            );
          if (entry.templateId) {
            const t = await tx.shiftTemplate.findUnique({
              where: { id: entry.templateId },
            });
            if (!t?.active) throw new BadRequestException('Template inactive');
            const start = `${entry.date}T${t.startTime}:00+08:00`;
            const end = `${nextDate(entry.date, t.overnight ? 1 : 0)}T${t.endTime}:00+08:00`;
            if (
              Date.parse(start) !== Date.parse(entry.startsAt) ||
              Date.parse(end) !== Date.parse(entry.endsAt)
            )
              throw new BadRequestException(
                'Shift times must match selected template',
              );
          }
        }
      }
      const existing = await tx.dutyRoster.findUnique({
        where: {
          departmentId_weekStart: {
            departmentId: dto.departmentId,
            weekStart: new Date(dto.weekStart),
          },
        },
      });
      this.version(existing?.version ?? 0, dto.version);
      const r = existing
        ? await tx.dutyRoster.update({
            where: { id: existing.id },
            data: { version: { increment: 1 }, draft: asJson(dto.entries) },
          })
        : await tx.dutyRoster.create({
            data: {
              departmentId: dto.departmentId,
              weekStart: new Date(dto.weekStart),
              draft: asJson(dto.entries),
            },
          });
      await this.log(tx, actor, r.id, 'ROSTER_DRAFT_SAVED', r.version);
      return this.rosterResponse(r);
    });
  }
  async publish(actor: AccessTokenPayload, id: string, dto: D.PublishDto) {
    this.permission(actor, 'hris:schedule');
    return this.mutate(async (tx) => {
      const r = await tx.dutyRoster.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Roster not found');
      await this.departmentAccess(tx, actor, r.departmentId);
      this.version(r.version, dto.version);
      if (r.publishedVersion === dto.version) return this.rosterResponse(r);
      const department = await tx.staffDepartment.findUniqueOrThrow({
        where: { id: r.departmentId },
      });
      if (!department.active)
        throw new ConflictException('Inactive department');
      const entries = D.rosterEntriesSchema.parse(r.draft);
      const old = await tx.staffDuty.findMany({
        where: { rosterId: id },
        include: { attendance: true },
      });
      for (const duty of old) {
        const entry = entries.find(
          (e) => e.staffId === duty.staffId && e.date === dateOnly(duty.date),
        );
        // Omitted already-released duties retain their attendance and history.
        if (duty.released && !entry) continue;
        const changed =
          !entry ||
          entry.kind !== duty.kind ||
          (entry.kind === 'SHIFT' &&
            (Date.parse(entry.startsAt) !== duty.startsAt?.getTime() ||
              Date.parse(entry.endsAt) !== duty.endsAt?.getTime()));
        if (changed && duty.attendance) {
          const employee = await this.staff(tx, actor, duty.staffId);
          this.noSelfApproval(actor, employee, employee.userId ?? '');
        }
        if (
          changed &&
          duty.attendance &&
          (!dto.correctionReason || !entry || entry.kind !== 'SHIFT')
        )
          throw new ConflictException(
            'Attendance-backed shifts require a correction reason and must remain shifts',
          );
      }
      // Release previous protection before rebuilding; rollback restores it on any failure.
      await tx.staffDuty.updateMany({
        where: { rosterId: id },
        data: { released: true },
      });
      for (const e of entries) {
        const s = await this.staff(tx, actor, e.staffId);
        if (
          s.departmentId !== r.departmentId ||
          s.status !== 'ACTIVE' ||
          e.date < dateOnly(s.startDate) ||
          (s.endDate && e.date > dateOnly(s.endDate))
        )
          throw new ConflictException('Duty is outside active employment');
        const start = e.kind === 'SHIFT' ? new Date(e.startsAt) : null;
        const end = e.kind === 'SHIFT' ? new Date(e.endsAt) : null;
        if (e.kind === 'SHIFT') {
          const leave = await tx.staffLeave.findFirst({
            where: {
              staffId: e.staffId,
              status: 'APPROVED',
              from: { lte: new Date(manilaDate(new Date(end!.getTime() - 1))) },
              to: { gte: new Date(e.date) },
            },
          });
          if (leave)
            throw new ConflictException('Duty overlaps approved leave');
          const overlap = await tx.staffDuty.findFirst({
            where: {
              staffId: e.staffId,
              released: false,
              kind: 'SHIFT',
              startsAt: { lt: end! },
              endsAt: { gt: start! },
            },
          });
          if (overlap) throw new ConflictException('Overlapping duty');
        }
        const previous = await tx.staffDuty.findUnique({
          where: {
            staffId_date: { staffId: e.staffId, date: new Date(e.date) },
          },
          include: { attendance: true },
        });
        if (
          previous &&
          previous.rosterId !== id &&
          (!previous.released || previous.attendance)
        )
          throw new ConflictException(
            'Duty date already belongs to another roster',
          );
        const duty = await tx.staffDuty.upsert({
          where: {
            staffId_date: { staffId: e.staffId, date: new Date(e.date) },
          },
          create: {
            staffId: e.staffId,
            rosterId: id,
            date: new Date(e.date),
            kind: e.kind,
            startsAt: start,
            endsAt: end,
          },
          update: {
            rosterId: id,
            kind: e.kind,
            startsAt: start,
            endsAt: end,
            released: false,
          },
        });
        if (
          previous?.attendance &&
          start &&
          end &&
          (previous.startsAt?.getTime() !== start.getTime() ||
            previous.endsAt?.getTime() !== end.getTime())
        )
          await this.writeAttendance(
            tx,
            actor,
            duty,
            {
              outcome: previous.attendance
                .outcome as D.AttendanceDto['outcome'],
              actualStart:
                previous.attendance.actualStart?.toISOString() ?? null,
              actualEnd: previous.attendance.actualEnd?.toISOString() ?? null,
              breakMinutes: previous.attendance.breakMinutes,
            },
            dto.correctionReason!,
            previous.attendance,
          );
      }
      await tx.rosterRevision.create({
        data: {
          rosterId: id,
          version: dto.version,
          actorId: actor.sub,
          snapshot: asJson(entries),
          reason: dto.correctionReason,
        },
      });
      const updated = await tx.dutyRoster.update({
        where: { id },
        data: { publishedVersion: dto.version },
      });
      await this.log(tx, actor, id, 'ROSTER_PUBLISHED', dto.version);
      const affected = new Set<string>();
      for (const duty of old) {
        const entry = entries.find(
          (e) => e.staffId === duty.staffId && e.date === dateOnly(duty.date),
        );
        if (!duty.released && !entry) affected.add(duty.staffId);
      }
      for (const entry of entries) {
        const previous = old.find(
          (duty) =>
            duty.staffId === entry.staffId &&
            dateOnly(duty.date) === entry.date,
        );
        if (
          !previous ||
          previous.released ||
          previous.kind !== entry.kind ||
          (entry.kind === 'SHIFT' &&
            (previous.startsAt?.getTime() !== Date.parse(entry.startsAt) ||
              previous.endsAt?.getTime() !== Date.parse(entry.endsAt)))
        )
          affected.add(entry.staffId);
      }
      await this.notifications?.schedule(tx, id, dto.version, [...affected]);
      return this.rosterResponse(updated);
    });
  }
  async rosterHistory(actor: AccessTokenPayload, id: string) {
    await this.roster(actor, id);
    return (
      await this.prisma.rosterRevision.findMany({
        where: { rosterId: id },
        orderBy: { version: 'asc' },
      })
    ).map((h) => ({
      ...h,
      snapshot: { entries: h.snapshot },
      createdAt: h.createdAt.toISOString(),
    }));
  }
  private attendanceResponse(a: StaffAttendance): D.AttendanceResponseDto {
    return {
      ...a,
      actualStart: a.actualStart?.toISOString() ?? null,
      actualEnd: a.actualEnd?.toISOString() ?? null,
    };
  }
  private dutyResponse(
    d: StaffDuty & { attendance: StaffAttendance | null },
  ): D.DutyListDto[number] {
    return {
      ...d,
      date: dateOnly(d.date),
      startsAt: d.startsAt?.toISOString() ?? null,
      endsAt: d.endsAt?.toISOString() ?? null,
      attendance: d.attendance ? this.attendanceResponse(d.attendance) : null,
      attendanceState:
        d.released || d.kind === 'DAY_OFF'
          ? 'NOT_REQUIRED'
          : !d.attendance
            ? 'PENDING'
            : d.attendance.outcome === 'PRESENT' &&
                (!d.attendance.actualStart || !d.attendance.actualEnd)
              ? 'INCOMPLETE'
              : 'RECORDED',
    };
  }
  private async rangeScope(
    actor: AccessTokenPayload,
    q: D.RangeQueryDto,
    self: boolean,
  ): Promise<Prisma.StaffDutyWhereInput> {
    const departmentId = self
      ? undefined
      : await this.departmentScope(actor, q.departmentId);
    const own = self ? await this.own(this.prisma, actor) : null;
    if (!self && q.staffId) await this.staff(this.prisma, actor, q.staffId);
    return {
      staffId: own?.id ?? q.staffId,
      staff: { departmentId },
      date: { gte: new Date(q.from), lte: new Date(q.to) },
    };
  }
  async duties(actor: AccessTokenPayload, q: D.RangeQueryDto, self = false) {
    if (!self) this.permission(actor, 'hris:read');
    const where = await this.rangeScope(actor, q, self);
    return (
      await this.prisma.staffDuty.findMany({
        where,
        include: { attendance: true },
        orderBy: [{ date: 'asc' }, { staffId: 'asc' }],
      })
    ).map((d) => this.dutyResponse(d));
  }
  private async duty(
    tx: DB,
    actor: AccessTokenPayload,
    id: string,
    self = false,
  ) {
    const d = await tx.staffDuty.findUnique({
      where: { id },
      include: { attendance: true },
    });
    if (!d) throw new NotFoundException('Duty not found');
    await this.staff(tx, actor, d.staffId, self);
    return d;
  }
  private async writeAttendance(
    tx: DB,
    actor: AccessTokenPayload,
    duty: StaffDuty,
    input: D.CorrectionDto['proposal'],
    reason: string,
    existing?: StaffAttendance | null,
  ) {
    if (
      duty.kind !== 'SHIFT' ||
      duty.released ||
      !duty.startsAt ||
      !duty.endsAt
    )
      throw new ConflictException(
        'Attendance requires a published active shift',
      );
    if (
      duty.startsAt > new Date() ||
      (input.actualStart && new Date(input.actualStart) > new Date()) ||
      (input.actualEnd && new Date(input.actualEnd) > new Date())
    )
      throw new BadRequestException('Cannot record future attendance');
    const data = metrics(input, duty.startsAt, duty.endsAt);
    const a = existing
      ? await tx.staffAttendance.update({
          where: { id: existing.id },
          data: { ...data, version: { increment: 1 } },
        })
      : await tx.staffAttendance.create({ data: { dutyId: duty.id, ...data } });
    await tx.attendanceRevision.create({
      data: {
        attendanceId: a.id,
        version: a.version,
        actorId: actor.sub,
        reason,
        snapshot: asJson(a),
      },
    });
    await this.log(tx, actor, a.id, 'ATTENDANCE_REVISION', a.version, reason);
    return this.attendanceResponse(a);
  }
  async recordAttendance(
    actor: AccessTokenPayload,
    id: string,
    dto: D.AttendanceDto,
  ) {
    this.permission(actor, 'hris:attendance');
    return this.mutate(async (tx) => {
      const d = await this.duty(tx, actor, id);
      const target =
        actor.role === 'MANAGER'
          ? await tx.staffProfile.findUnique({ where: { id: d.staffId } })
          : null;
      if (target?.userId === actor.sub)
        throw new ForbiddenException(
          'Managers cannot record their own attendance',
        );
      if (d.attendance)
        throw new ConflictException(
          'Use the correction request workflow for recorded attendance',
        );
      return this.writeAttendance(tx, actor, d, dto, DEFAULT_ATTENDANCE_REASON);
    });
  }
  async attendanceHistory(actor: AccessTokenPayload, id: string, self = false) {
    if (!self) this.permission(actor, 'hris:read');
    const a = await this.prisma.staffAttendance.findUnique({
      where: { id },
      include: { duty: true },
    });
    if (!a) throw new NotFoundException('Attendance not found');
    if (self) {
      const own = await this.own(this.prisma, actor);
      if (a.duty.staffId !== own.id)
        throw new NotFoundException('Attendance not found');
    } else await this.staff(this.prisma, actor, a.duty.staffId);
    return (
      await this.prisma.attendanceRevision.findMany({
        where: { attendanceId: id },
        orderBy: { version: 'asc' },
      })
    ).map((h) => ({
      ...h,
      snapshot: D.HistoryDto.schema.element.shape.snapshot.parse(h.snapshot),
      createdAt: h.createdAt.toISOString(),
    }));
  }
  private correctionResponse(c: AttendanceCorrection): D.CorrectionResponseDto {
    return {
      ...c,
      proposal: D.attendanceSchema.parse(c.proposal),
      createdAt: c.createdAt.toISOString(),
    };
  }
  async requestCorrection(
    actor: AccessTokenPayload,
    id: string,
    dto: D.CorrectionDto,
    self = false,
  ) {
    if (!self) this.permission(actor, 'hris:attendance');
    return this.mutate(async (tx) => {
      const a = await tx.staffAttendance.findUnique({
        where: { id },
        include: { duty: true },
      });
      if (!a) throw new NotFoundException('Attendance not found');
      const s = self
        ? await this.own(tx, actor)
        : await this.staff(tx, actor, a.duty.staffId);
      if (s.id !== a.duty.staffId)
        throw new NotFoundException('Attendance not found');
      this.version(a.version, dto.version);
      if (
        await tx.attendanceCorrection.findFirst({
          where: { attendanceId: id, status: 'PENDING' },
        })
      )
        throw new ConflictException(
          'Attendance already has a pending correction',
        );
      const c = await tx.attendanceCorrection.create({
        data: {
          attendanceId: id,
          baseVersion: dto.version,
          requestedBy: actor.sub,
          proposal: asJson(dto.proposal),
          reason: dto.reason,
        },
      });
      const requestEventAt = new Date();
      await tx.hrisRequestEvent.create({
        data: {
          correctionId: c.id,
          actorId: actor.sub,
          status: 'PENDING',
          reason: dto.reason,
          createdAt: requestEventAt,
        },
      });
      await this.log(
        tx,
        actor,
        c.id,
        'CORRECTION_REQUESTED',
        undefined,
        dto.reason,
      );
      if (this.adminAutoApproval(actor, actor.sub)) {
        await this.writeAttendance(
          tx,
          actor,
          a.duty,
          D.attendanceSchema.parse(c.proposal),
          c.reason,
          a,
        );
        const approved = await tx.attendanceCorrection.update({
          where: { id: c.id },
          data: {
            status: 'APPROVED',
            reviewedBy: actor.sub,
            reviewReason: null,
          },
        });
        await tx.hrisRequestEvent.create({
          data: {
            correctionId: c.id,
            actorId: actor.sub,
            status: 'APPROVED',
            reason: DEFAULT_APPROVED_REASON,
            createdAt: new Date(requestEventAt.getTime() + 1),
          },
        });
        await this.log(
          tx,
          actor,
          c.id,
          'CORRECTION_APPROVED',
          undefined,
          DEFAULT_APPROVED_REASON,
        );
        return this.correctionResponse(approved);
      }
      return this.correctionResponse(c);
    });
  }
  private noSelfApproval(
    actor: AccessTokenPayload,
    staff: StaffProfile,
    requestedBy: string,
  ) {
    if (staff.userId === actor.sub || requestedBy === actor.sub)
      throw new ForbiddenException(
        'You cannot approve or reject your own request',
      );
  }
  async reviewCorrection(
    actor: AccessTokenPayload,
    id: string,
    dto: D.ReviewDto,
  ) {
    this.permission(actor, 'hris:approve');
    return this.mutate(async (tx) => {
      const c = await tx.attendanceCorrection.findUnique({
        where: { id },
        include: { attendance: { include: { duty: true } } },
      });
      if (!c) throw new NotFoundException('Correction not found');
      const staff = await this.staff(tx, actor, c.attendance.duty.staffId);
      this.noSelfApproval(actor, staff, c.requestedBy);
      const reviewReason = dto.reason ?? null;
      if (
        c.status === dto.decision &&
        c.reviewedBy === actor.sub &&
        c.reviewReason === reviewReason
      )
        return this.correctionResponse(c);
      if (c.status !== 'PENDING')
        throw new ConflictException('Request has already been decided');
      if (dto.decision === 'APPROVED') {
        this.version(c.attendance.version, c.baseVersion);
        await this.writeAttendance(
          tx,
          actor,
          c.attendance.duty,
          D.attendanceSchema.parse(c.proposal),
          c.reason,
          c.attendance,
        );
      }
      const updated = await tx.attendanceCorrection.update({
        where: { id },
        data: {
          status: dto.decision,
          reviewedBy: actor.sub,
          reviewReason,
        },
      });
      await tx.hrisRequestEvent.create({
        data: {
          correctionId: id,
          actorId: actor.sub,
          status: dto.decision,
          reason: dto.reason ?? DEFAULT_APPROVED_REASON,
        },
      });
      await this.log(
        tx,
        actor,
        id,
        'CORRECTION_' + dto.decision,
        undefined,
        dto.reason ?? DEFAULT_APPROVED_REASON,
      );
      return this.correctionResponse(updated);
    });
  }
  async corrections(
    actor: AccessTokenPayload,
    q: D.RangeQueryDto,
    self = false,
  ) {
    if (!self) this.permission(actor, 'hris:read');
    const where = await this.rangeScope(actor, q, self);
    return (
      await this.prisma.attendanceCorrection.findMany({
        where: { attendance: { duty: where } },
        orderBy: { createdAt: 'desc' },
      })
    ).map((c) => this.correctionResponse(c));
  }
  private leaveResponse(l: StaffLeave): D.LeaveResponseDto {
    return {
      ...l,
      from: dateOnly(l.from),
      to: dateOnly(l.to),
      createdAt: l.createdAt.toISOString(),
    };
  }
  private async decideLeave(
    tx: DB,
    actor: AccessTokenPayload,
    leave: StaffLeave,
    staff: StaffProfile,
    decision: 'APPROVED' | 'REJECTED',
    reviewReason: string | null,
    decisionEventAt = new Date(),
  ) {
    if (decision === 'APPROVED') {
      if (staff.status !== 'ACTIVE' || leave.from < staff.startDate)
        throw new ConflictException('Staff employment changed');
      if (
        await tx.staffLeave.count({
          where: {
            staffId: leave.staffId,
            id: { not: leave.id },
            status: 'APPROVED',
            from: { lte: leave.to },
            to: { gte: leave.from },
          },
        })
      )
        throw new ConflictException('Approved leave overlap');
      const duties = await tx.staffDuty.findMany({
        where: {
          staffId: leave.staffId,
          released: false,
          kind: 'SHIFT',
          startsAt: {
            lt: new Date(`${nextDate(dateOnly(leave.to))}T00:00:00+08:00`),
          },
          endsAt: { gt: new Date(`${dateOnly(leave.from)}T00:00:00+08:00`) },
        },
        include: { attendance: true },
      });
      if (
        duties.some((d) => d.attendance && d.attendance.outcome !== 'EXCUSED')
      )
        throw new ConflictException(
          'Correct existing attendance to EXCUSED before leave approval',
        );
      await tx.staffDuty.updateMany({
        where: { id: { in: duties.map((d) => d.id) } },
        data: { released: true },
      });
      if (duties.length)
        await this.notifications?.schedule(
          tx,
          leave.id,
          1,
          [leave.staffId],
          true,
        );
    }
    const updated = await tx.staffLeave.update({
      where: { id: leave.id },
      data: {
        status: decision,
        reviewedBy: actor.sub,
        reviewReason,
      },
    });
    await tx.hrisRequestEvent.create({
      data: {
        leaveId: leave.id,
        actorId: actor.sub,
        status: decision,
        reason:
          reviewReason ??
          (decision === 'APPROVED' ? DEFAULT_APPROVED_REASON : 'Rejected'),
        createdAt: decisionEventAt,
      },
    });
    await this.log(
      tx,
      actor,
      leave.id,
      'LEAVE_' + decision,
      undefined,
      reviewReason ??
        (decision === 'APPROVED' ? DEFAULT_APPROVED_REASON : 'Rejected'),
    );
    return this.leaveResponse(updated);
  }
  async requestLeave(actor: AccessTokenPayload, dto: D.LeaveDto, self = false) {
    if (!self) this.permission(actor, 'hris:leave');
    return this.mutate(async (tx) => {
      const s = self
        ? await this.own(tx, actor)
        : dto.staffId
          ? await this.staff(tx, actor, dto.staffId)
          : null;
      if (!s) throw new BadRequestException('staffId is required');
      if (self && dto.staffId && dto.staffId !== s.id)
        throw new ForbiddenException(
          'Cannot request leave for another employee',
        );
      if (s.status !== 'ACTIVE' || dto.from < dateOnly(s.startDate))
        throw new ConflictException('Leave is outside active employment');
      if (!dto.reason)
        throw new BadRequestException('Leave reason is required');
      const overlap = await tx.staffLeave.findFirst({
        where: {
          staffId: s.id,
          status: { in: ['PENDING', 'APPROVED'] },
          from: { lte: new Date(dto.to) },
          to: { gte: new Date(dto.from) },
        },
      });
      if (overlap)
        throw new ConflictException(
          'Leave overlaps another pending or approved request',
        );
      const l = await tx.staffLeave.create({
        data: {
          staffId: s.id,
          from: new Date(dto.from),
          to: new Date(dto.to),
          reason: dto.reason,
          requestedBy: actor.sub,
        },
      });
      const requestEventAt = new Date();
      await tx.hrisRequestEvent.create({
        data: {
          leaveId: l.id,
          actorId: actor.sub,
          status: 'PENDING',
          reason: dto.reason,
          createdAt: requestEventAt,
        },
      });
      await this.log(tx, actor, l.id, 'LEAVE_REQUESTED', undefined, dto.reason);
      if (this.adminAutoApproval(actor, actor.sub))
        return this.decideLeave(
          tx,
          actor,
          l,
          s,
          'APPROVED',
          null,
          new Date(requestEventAt.getTime() + 1),
        );
      return this.leaveResponse(l);
    });
  }
  async reviewLeave(actor: AccessTokenPayload, id: string, dto: D.ReviewDto) {
    this.permission(actor, 'hris:approve');
    return this.mutate(async (tx) => {
      const l = await tx.staffLeave.findUnique({ where: { id } });
      if (!l) throw new NotFoundException('Leave not found');
      const staff = await this.staff(tx, actor, l.staffId);
      this.noSelfApproval(actor, staff, l.requestedBy);
      const reviewReason = dto.reason ?? null;
      if (
        l.status === dto.decision &&
        l.reviewedBy === actor.sub &&
        l.reviewReason === reviewReason
      )
        return this.leaveResponse(l);
      if (l.status !== 'PENDING')
        throw new ConflictException('Request has already been decided');
      return this.decideLeave(tx, actor, l, staff, dto.decision, reviewReason);
    });
  }
  async cancelLeave(
    actor: AccessTokenPayload,
    id: string,
    dto: D.ReasonDto | D.WithdrawalDto,
    self = false,
  ) {
    if (!self) this.permission(actor, 'hris:approve');
    return this.mutate(async (tx) => {
      const l = await tx.staffLeave.findUnique({ where: { id } });
      if (!l) throw new NotFoundException('Leave not found');
      const reason = dto.reason ?? DEFAULT_WITHDRAWN_REASON;
      if (self) {
        const s = await this.own(tx, actor);
        if (s.id !== l.staffId) throw new NotFoundException('Leave not found');
        if (
          l.status === 'WITHDRAWN' &&
          l.reviewedBy === actor.sub &&
          l.reviewReason === reason
        )
          return this.leaveResponse(l);
        if (l.status !== 'PENDING')
          throw new ConflictException(
            'Employees can withdraw pending requests only',
          );
      } else {
        const employee = await this.staff(tx, actor, l.staffId);
        if (!dto.reason)
          throw new BadRequestException('Cancellation reason is required');
        if (
          l.status === 'CANCELLED' &&
          l.reviewedBy === actor.sub &&
          l.reviewReason === reason
        )
          return this.leaveResponse(l);
        const administrativeSelfCancellation =
          l.requestedBy === actor.sub &&
          (actor.role === 'ADMIN' || actor.role === 'SUPERADMIN');
        if (
          !administrativeSelfCancellation &&
          (l.status !== 'PENDING' || l.requestedBy !== actor.sub)
        )
          this.noSelfApproval(actor, employee, l.requestedBy);
      }
      const status = self
        ? 'WITHDRAWN'
        : l.status === 'PENDING'
          ? 'WITHDRAWN'
          : 'CANCELLED';
      if (!['PENDING', 'APPROVED'].includes(l.status))
        throw new ConflictException('Request cannot be cancelled');
      const updated = await tx.staffLeave.update({
        where: { id },
        data: { status, reviewedBy: actor.sub, reviewReason: reason },
      });
      await tx.hrisRequestEvent.create({
        data: { leaveId: id, actorId: actor.sub, status, reason },
      });
      await this.log(tx, actor, id, 'LEAVE_' + status, undefined, reason);
      return this.leaveResponse(updated);
    });
  }
  async leaves(actor: AccessTokenPayload, q: D.RangeQueryDto, self = false) {
    if (!self) this.permission(actor, 'hris:read');
    const scope = await this.rangeScope(actor, q, self);
    return (
      await this.prisma.staffLeave.findMany({
        where: {
          staffId:
            typeof scope.staffId === 'string' ? scope.staffId : undefined,
          staff: scope.staff,
          from: { lte: new Date(q.to) },
          to: { gte: new Date(q.from) },
        },
        orderBy: { from: 'asc' },
      })
    ).map((l) => this.leaveResponse(l));
  }
  async requestHistory(
    actor: AccessTokenPayload,
    id: string,
    kind: 'leave' | 'correction',
    self = false,
  ) {
    if (!self) this.permission(actor, 'hris:read');
    let staffId: string;
    if (kind === 'leave') {
      const request = await this.prisma.staffLeave.findUnique({
        where: { id },
      });
      if (!request) throw new NotFoundException('Leave not found');
      staffId = request.staffId;
    } else {
      const request = await this.prisma.attendanceCorrection.findUnique({
        where: { id },
        include: { attendance: { include: { duty: true } } },
      });
      if (!request) throw new NotFoundException('Correction not found');
      staffId = request.attendance.duty.staffId;
    }
    if (self) {
      const employee = await this.own(this.prisma, actor);
      if (employee.id !== staffId)
        throw new NotFoundException('Request not found');
    } else await this.staff(this.prisma, actor, staffId);
    return (
      await this.prisma.hrisRequestEvent.findMany({
        where: kind === 'leave' ? { leaveId: id } : { correctionId: id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map((e) => ({
      id: e.id,
      actorId: e.actorId,
      status: e.status,
      reason: e.reason,
      createdAt: e.createdAt.toISOString(),
    }));
  }
  async summary(
    actor: AccessTokenPayload,
    q: D.RangeQueryDto,
    self = false,
  ): Promise<D.SummaryDto> {
    const duties = await this.duties(actor, q, self);
    const leaves = await this.leaves(actor, q, self);
    const result = {
      scheduled: 0,
      pending: 0,
      incomplete: 0,
      present: 0,
      absent: 0,
      excused: 0,
      dayOffs: 0,
      leaveDays: 0,
      workedMinutes: 0,
      lateMinutes: 0,
      undertimeMinutes: 0,
    };
    for (const d of duties) {
      if (d.released) continue;
      if (d.kind === 'DAY_OFF') {
        result.dayOffs++;
        continue;
      }
      result.scheduled++;
      if (d.attendanceState === 'PENDING') result.pending++;
      if (d.attendanceState === 'INCOMPLETE') result.incomplete++;
      if (d.attendance) {
        const a = d.attendance;
        if (a.outcome === 'PRESENT') result.present++;
        if (a.outcome === 'ABSENT') result.absent++;
        if (a.outcome === 'EXCUSED') result.excused++;
        result.workedMinutes += a.workedMinutes;
        result.lateMinutes += a.lateMinutes;
        result.undertimeMinutes += a.undertimeMinutes;
      }
    }
    for (const l of leaves) {
      if (l.status === 'APPROVED')
        result.leaveDays +=
          (Date.parse(l.to < q.to ? l.to : q.to) -
            Date.parse(l.from > q.from ? l.from : q.from)) /
            86400000 +
          1;
    }
    return result;
  }
}
